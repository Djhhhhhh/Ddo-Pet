#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
BUILD_DIR="$ANDROID_DIR/build"
DIST_DIR="$ROOT_DIR/dist"
KEYSTORE="$ANDROID_DIR/ddo-pet.keystore"

# Resolve Android SDK & Build Tools
SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
if [ ! -d "$SDK_ROOT" ] && [ -d "/opt/homebrew/share/android-commandlinetools" ]; then
  SDK_ROOT="/opt/homebrew/share/android-commandlinetools"
fi

if [ ! -d "$SDK_ROOT/build-tools" ] || [ ! -d "$SDK_ROOT/platforms" ]; then
  echo "Android SDK build-tools or platforms not found under $SDK_ROOT" >&2
  exit 1
fi

BUILD_TOOLS_DIR="$(ls -d "$SDK_ROOT"/build-tools/* | sort -V | tail -n 1)"
PLATFORM_DIR="$(ls -d "$SDK_ROOT"/platforms/android-* | sort -V | tail -n 1)"
ANDROID_JAR="$PLATFORM_DIR/android.jar"

# Prefer JDK 17+ if installed via Homebrew (d8 & apksigner require Java 11+)
if [ -d "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home" ]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
  export PATH="$JAVA_HOME/bin:$PATH"
elif [ -d "/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home" ]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk/libexec/openjdk.jdk/Contents/Home"
  export PATH="$JAVA_HOME/bin:$PATH"
fi

echo "Using JAVA_HOME=${JAVA_HOME:-default}"
echo "Using BUILD_TOOLS=$BUILD_TOOLS_DIR"
echo "Using PLATFORM=$PLATFORM_DIR"

rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/gen/cn/ddoai/pet" "$BUILD_DIR/obj" "$BUILD_DIR/dex" "$BUILD_DIR/assets/www" "$DIST_DIR"

# Auto-detect host LAN IP so APK connects out-of-the-box with zero manual setup
DEFAULT_IP="$(node -e "console.log(require('$ROOT_DIR/server/network').getPrimaryLanIp())" 2>/dev/null || true)"
if [ -n "${DDO_PET_DEFAULT_HOST:-${DDO_ORB_DEFAULT_HOST:-}}" ]; then
  DEFAULT_HOST="${DDO_PET_DEFAULT_HOST:-$DDO_ORB_DEFAULT_HOST}"
elif [ -n "$DEFAULT_IP" ] && [ "$DEFAULT_IP" != "127.0.0.1" ]; then
  DEFAULT_HOST="http://${DEFAULT_IP}:27182"
else
  DEFAULT_HOST=""
fi
CLIENT_HASH="$(node -e "const fs=require('fs'),c=require('crypto'),p=require('path'),h=c.createHash('sha1');for(const f of ['index.html','engine.js'])h.update(fs.readFileSync(p.join('$ROOT_DIR','client',f)));console.log(h.digest('hex').slice(0,12));")"
VERSION_CODE="$(grep -o 'versionCode="[0-9]*"' "$ANDROID_DIR/AndroidManifest.xml" | grep -o '[0-9]*' | head -n 1)"
VERSION_CODE="${VERSION_CODE:-1}"
echo "Baking DEFAULT_HOST=$DEFAULT_HOST | CLIENT_HASH=$CLIENT_HASH | VERSION_CODE=$VERSION_CODE"

cat > "$BUILD_DIR/gen/cn/ddoai/pet/BuildConfig.java" <<EOF
package cn.ddoai.pet;

public final class BuildConfig {
    public static final String DEFAULT_HOST = "$DEFAULT_HOST";
    public static final String CLIENT_HASH = "$CLIENT_HASH";
    public static final int VERSION_CODE = $VERSION_CODE;
}
EOF

# Sync latest client assets into APK
cp "$ROOT_DIR/client/index.html" "$BUILD_DIR/assets/www/index.html"
cp "$ROOT_DIR/client/engine.js" "$BUILD_DIR/assets/www/engine.js"
cp "$ROOT_DIR/client/manifest.json" "$BUILD_DIR/assets/www/manifest.json"

# 1. Compile Android resources with aapt2
"$BUILD_TOOLS_DIR/aapt2" compile --dir "$ANDROID_DIR/res" -o "$BUILD_DIR/res.zip"

# 2. Link resources + manifest + assets -> unsigned base APK + R.java
"$BUILD_TOOLS_DIR/aapt2" link \
  -o "$BUILD_DIR/unaligned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" \
  --java "$BUILD_DIR/gen" \
  -A "$BUILD_DIR/assets" \
  "$BUILD_DIR/res.zip"

# 3. Compile Java sources (target Java 8 bytecode for full Mate 10 Pro compatibility)
javac --release 8 \
  -classpath "$ANDROID_JAR" \
  -d "$BUILD_DIR/obj" \
  "$BUILD_DIR/gen/cn/ddoai/pet/R.java" \
  "$BUILD_DIR/gen/cn/ddoai/pet/BuildConfig.java" \
  "$ANDROID_DIR/src/cn/ddoai/pet/MainActivity.java"

# 4. Convert .class -> classes.dex via d8
CLASS_FILES=()
while IFS= read -r -d '' f; do CLASS_FILES+=("$f"); done < <(find "$BUILD_DIR/obj" -name '*.class' -print0)
"$BUILD_TOOLS_DIR/d8" --min-api 24 --lib "$ANDROID_JAR" --output "$BUILD_DIR/dex" "${CLASS_FILES[@]}"

# 5. Pack classes.dex into APK
(cd "$BUILD_DIR/dex" && zip -q -u "$BUILD_DIR/unaligned.apk" classes.dex)

# 6. Align APK
"$BUILD_TOOLS_DIR/zipalign" -f -p 4 "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk"

# 7. Create local release-compatible signing key (valid 30 years) if missing
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias ddo-pet \
    -keyalg RSA -keysize 2048 -validity 10950 \
    -storepass ddopet2026 -keypass ddopet2026 \
    -dname "CN=Ddo-Pet, OU=Ddo, O=DdoAI, L=Local, S=Local, C=CN"
fi

# 8. Sign APK (v1 + v2 + v3 schemes for Android 7 through Android 14 / HarmonyOS)
"$BUILD_TOOLS_DIR/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias ddo-pet \
  --ks-pass pass:ddopet2026 \
  --key-pass pass:ddopet2026 \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --out "$DIST_DIR/ddo-pet.apk" \
  "$BUILD_DIR/aligned.apk"

"$BUILD_TOOLS_DIR/apksigner" verify --verbose "$DIST_DIR/ddo-pet.apk"
ls -lh "$DIST_DIR/ddo-pet.apk"
