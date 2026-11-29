// Patches the freshly generated Capacitor Android project (run after `npx cap add android`).
// Every edit asserts that its anchor exists, so a template change fails loudly instead of silently.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const androidDir = path.join(root, 'android');
const appDir = path.join(androidDir, 'app');

const CHAQUOPY_VERSION = '17.2.0';
const PYTHON_VERSION = '3.13';

function read(p) {
  return fs.readFileSync(p, 'utf8');
}
function write(p, s) {
  fs.writeFileSync(p, s);
}
function patch(file, edits) {
  let s = read(file);
  for (const { find, replace, once = true } of edits) {
    if (!s.includes(find)) {
      throw new Error(`Patch anchor not found in ${path.relative(root, file)}:\n${find}`);
    }
    s = once ? s.replace(find, replace) : s.split(find).join(replace);
  }
  write(file, s);
  console.log('patched', path.relative(root, file));
}

// 0. Fixed debug signing key, so every build can be installed over the previous one
// (a personal-use key; fine to keep in a private repo)
const KEYSTORE_B64 =
  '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';
fs.writeFileSync(path.join(androidDir, 'reelvault.keystore'), Buffer.from(KEYSTORE_B64, 'base64'));
console.log('wrote android/reelvault.keystore');

// 1. Root build.gradle: Chaquopy classpath
patch(path.join(androidDir, 'build.gradle'), [
  {
    find: "classpath 'com.android.tools.build:gradle:",
    replace: `classpath 'com.chaquo.python:gradle:${CHAQUOPY_VERSION}'\n        classpath 'com.android.tools.build:gradle:`,
  },
]);

// 2. App build.gradle
patch(path.join(appDir, 'build.gradle'), [
  {
    find: "apply plugin: 'com.android.application'",
    replace: "apply plugin: 'com.android.application'\napply plugin: 'com.chaquo.python'",
  },
  {
    // 64-bit ARM phones only (Python 3.12+ has no 32-bit builds)
    find: 'versionName "1.0"',
    replace: 'versionName "1.0"\n        ndk {\n            abiFilters "arm64-v8a"\n        }',
  },
  {
    // ffmpeg binaries must be extracted to disk so they can be executed
    find: '    buildTypes {',
    replace:
      '    packaging {\n        jniLibs {\n            useLegacyPackaging = true\n        }\n    }\n    signingConfigs {\n        debug {\n            storeFile file("$rootDir/reelvault.keystore")\n            storePassword "reelvault"\n            keyAlias "reelvault"\n            keyPassword "reelvault"\n        }\n    }\n    buildTypes {',
  },
  {
    find: 'repositories {\n    flatDir{',
    replace:
      `chaquopy {\n    defaultConfig {\n        version = "${PYTHON_VERSION}"\n        pip {\n            install "yt-dlp"\n        }\n    }\n}\n\nrepositories {\n    flatDir{`,
  },
]);

// 3. More memory for the Gradle daemon
const gp = path.join(androidDir, 'gradle.properties');
write(gp, read(gp).replace(/org\.gradle\.jvmargs=.*/, 'org.gradle.jvmargs=-Xmx3g'));
console.log('patched android/gradle.properties');

// 4. Java sources + Python source
const javaDir = path.join(appDir, 'src/main/java/com/reelvault/app');
fs.mkdirSync(javaDir, { recursive: true });
for (const f of ['MainActivity.java', 'YtBridgePlugin.java']) {
  fs.copyFileSync(path.join(here, 'java', f), path.join(javaDir, f));
  console.log('copied', f);
}
const pyDir = path.join(appDir, 'src/main/python');
fs.mkdirSync(pyDir, { recursive: true });
fs.copyFileSync(path.join(here, 'python/ytbridge.py'), path.join(pyDir, 'ytbridge.py'));
console.log('copied ytbridge.py');

console.log('Android project patched.');
