#!/usr/bin/env node
/**
 * Ensures the extra Android permissions this app needs (microphone, for
 * on-device speech recognition) are present in the freshly-generated
 * Capacitor Android project's AndroidManifest.xml.
 *
 * The @capacitor-community/speech-recognition plugin ships its own
 * AndroidManifest.xml which the Android Gradle manifest merger folds in
 * automatically — this script is just a defense-in-depth safety net in
 * case that merge is ever skipped or the plugin changes.
 *
 * Usage: node scripts/add-android-permissions.js android/app/src/main/AndroidManifest.xml
 */
const fs = require("fs");

const file = process.argv[2];
if (!file) {
  console.error("Usage: node add-android-permissions.js <path-to-AndroidManifest.xml>");
  process.exit(1);
}

const permissions = [
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS",
];

let manifest = fs.readFileSync(file, "utf8");
let changed = false;

for (const perm of permissions) {
  if (manifest.includes(`"${perm}"`)) continue;
  const tag = `    <uses-permission android:name="${perm}" />\n`;
  if (manifest.includes("<application")) {
    manifest = manifest.replace("<application", tag + "\n    <application");
    changed = true;
  } else {
    console.error(`Could not find an <application> tag to anchor '${perm}' before — template may have changed.`);
    process.exit(1);
  }
}

if (changed) {
  fs.writeFileSync(file, manifest, "utf8");
  console.log("Patched " + file + " with microphone permissions.");
} else {
  console.log("Permissions already present, skipping patch.");
}
