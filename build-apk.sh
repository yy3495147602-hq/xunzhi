#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BUILD_DIR="${BUILD_DIR:-$ROOT/build}"
ANDROID_DIR="$ROOT/android"
WEB_DIR="$ROOT/web"
ANDROID_JAR="${ANDROID_JAR:-}"
BUILD_TOOLS_DIR="${BUILD_TOOLS_DIR:-}"

die() {
  echo "error: $*" >&2
  exit 1
}

command -v javac >/dev/null 2>&1 || die "javac is required (JDK 17 recommended)"
command -v keytool >/dev/null 2>&1 || die "keytool is required (JDK)"
command -v zip >/dev/null 2>&1 || die "zip is required"

find_android_jar() {
  if [ -n "$ANDROID_JAR" ]; then
    [ -f "$ANDROID_JAR" ] || die "ANDROID_JAR does not exist: $ANDROID_JAR"
    printf '%s\n' "$ANDROID_JAR"
    return 0
  fi
  local base candidate
  for base in "${ANDROID_SDK_ROOT:-}" "${ANDROID_HOME:-}" "$ROOT/sdk_download"; do
    [ -n "$base" ] || continue
    for candidate in "$base/platforms/android-34/android.jar" "$base/pf34/android-34/android.jar" "$base/pf/android-35/android.jar"; do
      if [ -f "$candidate" ]; then
        printf '%s\n' "$candidate"
        return 0
      fi
    done
  done
  candidate="$(find "$ROOT/sdk_download" -type f -path '*/android-34/android.jar' 2>/dev/null | head -n 1 || true)"
  if [ -n "$candidate" ]; then
    printf '%s\n' "$candidate"
    return 0
  fi
  return 1
}

find_build_tools() {
  local base found
  for base in "$BUILD_TOOLS_DIR" "${ANDROID_SDK_ROOT:-}/build-tools" "${ANDROID_HOME:-}/build-tools" "$ROOT/sdk_download/build-tools" "$ROOT/sdk_download/bt"; do
    [ -n "$base" ] || continue
    [ -d "$base" ] || continue
    found="$(find "$base" -maxdepth 2 -type f -name d8 -printf '%h\n' 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$found" ]; then
      printf '%s\n' "$found"
      return 0
    fi
  done
  return 1
}

if [ -z "$ANDROID_JAR" ]; then
  ANDROID_JAR="$(find_android_jar || true)"
fi
[ -n "$ANDROID_JAR" ] || die "android.jar not found. Set ANDROID_JAR to an Android 34 platform android.jar."

if [ -z "$BUILD_TOOLS_DIR" ]; then
  BUILD_TOOLS_DIR="$(find_build_tools || true)"
fi

if [ -z "${D8:-}" ]; then
  if command -v d8 >/dev/null 2>&1; then
    D8="$(command -v d8)"
  elif [ -n "$BUILD_TOOLS_DIR" ] && [ -x "$BUILD_TOOLS_DIR/d8" ]; then
    D8="$BUILD_TOOLS_DIR/d8"
  else
    die "d8 not found. Set D8 or BUILD_TOOLS_DIR. Install Android SDK build-tools."
  fi
fi

if [ -z "${AAPT:-}" ]; then
  if command -v aapt >/dev/null 2>&1; then
    AAPT="$(command -v aapt)"
  elif [ -n "$BUILD_TOOLS_DIR" ] && [ -x "$BUILD_TOOLS_DIR/aapt" ]; then
    AAPT="$BUILD_TOOLS_DIR/aapt"
  else
    die "aapt not found. Install Android build-tools or Debian package 'aapt'."
  fi
fi

if [ -z "${ZIPALIGN:-}" ]; then
  if command -v zipalign >/dev/null 2>&1; then
    ZIPALIGN="$(command -v zipalign)"
  elif [ -n "$BUILD_TOOLS_DIR" ] && [ -x "$BUILD_TOOLS_DIR/zipalign" ]; then
    ZIPALIGN="$BUILD_TOOLS_DIR/zipalign"
  else
    die "zipalign not found. Install Android build-tools or system zipalign."
  fi
fi

if [ -z "${APKSIGNER:-}" ]; then
  if command -v apksigner >/dev/null 2>&1; then
    APKSIGNER="$(command -v apksigner)"
  elif [ -n "$BUILD_TOOLS_DIR" ] && [ -x "$BUILD_TOOLS_DIR/apksigner" ]; then
    APKSIGNER="$BUILD_TOOLS_DIR/apksigner"
  else
    die "apksigner not found. Install Android build-tools or system apksigner."
  fi
fi

KEYSTORE="${KEYSTORE:-$BUILD_DIR/xunzhi-release.keystore}"
KEY_ALIAS="${KEY_ALIAS:-xunzhi}"
KS_PASS="${KS_PASS:-xunzhi2026}"
KEY_PASS="${KEY_PASS:-$KS_PASS}"
VERSION="$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$ANDROID_DIR/AndroidManifest.xml" | head -n 1)"
VERSION="${VERSION:-1.0.0}"
APK_OUT="$BUILD_DIR/xunzhi-v$VERSION.apk"

echo "== staging web assets =="
rm -rf "$ANDROID_DIR/assets/www"
mkdir -p "$ANDROID_DIR/assets/www"
cp -R "$WEB_DIR/." "$ANDROID_DIR/assets/www/"
rm -f "$ANDROID_DIR/assets/www/icons/icon-1024.png"

echo "== preparing build =="
mkdir -p "$BUILD_DIR"
rm -rf "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/gen"
mkdir -p "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/gen"
rm -f "$BUILD_DIR/app-unsigned.apk" "$BUILD_DIR/app-with-dex.apk" "$BUILD_DIR/app-aligned.apk" "$APK_OUT" "$APK_OUT.idsig"

echo "== packaging resources with aapt =="
"$AAPT" package -f -m \
  -M "$ANDROID_DIR/AndroidManifest.xml" \
  -S "$ANDROID_DIR/res" \
  -A "$ANDROID_DIR/assets" \
  -I "$ANDROID_JAR" \
  -J "$BUILD_DIR/gen" \
  -F "$BUILD_DIR/app-unsigned.apk" \
  --min-sdk-version 23 \
  --target-sdk-version 34

echo "== compiling java =="
find "$ANDROID_DIR/src" -name '*.java' > "$BUILD_DIR/sources.txt"
javac --release 11 -classpath "$ANDROID_JAR" -d "$BUILD_DIR/classes" @"$BUILD_DIR/sources.txt"

echo "== dexing =="
find "$BUILD_DIR/classes" -name '*.class' > "$BUILD_DIR/classes.txt"
"$D8" --release --lib "$ANDROID_JAR" --min-api 23 --output "$BUILD_DIR/dex" @"$BUILD_DIR/classes.txt"

echo "== packaging classes.dex =="
cp "$BUILD_DIR/app-unsigned.apk" "$BUILD_DIR/app-with-dex.apk"
(cd "$BUILD_DIR/dex" && zip -q -j "$BUILD_DIR/app-with-dex.apk" classes.dex)

echo "== aligning =="
"$ZIPALIGN" -f 4 "$BUILD_DIR/app-with-dex.apk" "$BUILD_DIR/app-aligned.apk"

echo "== signing =="
if [ ! -f "$KEYSTORE" ]; then
  echo "Generating a local signing key at $KEYSTORE"
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storepass "$KS_PASS" \
    -keypass "$KEY_PASS" \
    -dname "CN=Xunzhi, OU=HexAQILab, O=HexAQILab, L=Beijing, C=CN" >/dev/null 2>&1
fi
"$APKSIGNER" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KS_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --out "$APK_OUT" \
  "$BUILD_DIR/app-aligned.apk"

echo "== verify =="
"$APKSIGNER" verify --verbose "$APK_OUT" | head -n 6
echo "APK: $APK_OUT"
sha256sum "$APK_OUT"
