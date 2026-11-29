# Build the ReelVault APK on GitHub (no tools needed on your PC)

1. Create a new repository on github.com (private is fine).
2. Upload ALL the files from this folder to it (Add file -> Upload files, drag everything in, Commit).
   Check that `.github/workflows/build-apk.yml` made it. If not: Add file -> Create new file,
   name it `.github/workflows/build-apk.yml` and paste the contents of `build-apk.yml` from this folder.
3. Open the repo's **Actions** tab -> **Build Android APK** -> **Run workflow**.
4. Wait about 10-20 minutes. When it turns green, open the run and download **ReelVault-apk** at the bottom.
5. Unzip it, copy `app-debug.apk` to your phone, tap it, and allow "Install unknown apps" when asked.

If the run turns red: open it, click the red step, and copy the last ~40 lines of the log to Claude.
