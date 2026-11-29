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
      '    packaging {\n        jniLibs {\n            useLegacyPackaging = true\n        }\n    }\n    buildTypes {',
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
