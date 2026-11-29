package com.reelvault.app;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import com.chaquo.python.PyObject;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Thin bridge between the web UI and the Python download engine (ytbridge.py).
 * All engine logic lives in Python; this class only forwards calls on a worker
 * thread and saves finished files into the phone's gallery.
 */
@CapacitorPlugin(name = "YtBridge")
public class YtBridgePlugin extends Plugin {
    private final ExecutorService executor = Executors.newFixedThreadPool(6);
    private PyObject module;

    private synchronized PyObject engine() {
        if (module == null) {
            Context ctx = getContext().getApplicationContext();
            if (!Python.isStarted()) {
                Python.start(new AndroidPlatform(ctx));
            }
            module = Python.getInstance().getModule("ytbridge");
            module.callAttr(
                "init",
                ctx.getFilesDir().getAbsolutePath(),
                ctx.getCacheDir().getAbsolutePath(),
                ctx.getApplicationInfo().nativeLibraryDir
            );
        }
        return module;
    }

    @PluginMethod
    public void rpc(PluginCall call) {
        final String fn = call.getString("fn");
        final String args = call.getString("args", "{}");
        executor.execute(() -> {
            try {
                PyObject result = engine().callAttr("dispatch", fn, args);
                JSObject out = new JSObject();
                out.put("result", result.toString());
                call.resolve(out);
            } catch (Throwable t) {
                String msg = t.getMessage();
                call.reject(msg == null || msg.isEmpty() ? t.toString() : msg);
            }
        });
    }

    @PluginMethod
    public void saveToGallery(PluginCall call) {
        final String path = call.getString("path");
        final String name = call.getString("name", "reel");
        final String mime = call.getString("mimeType", "video/mp4");
        executor.execute(() -> {
            try {
                JSObject out = new JSObject();
                if (path == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                    out.put("saved", false);
                    call.resolve(out);
                    return;
                }
                boolean audio = mime.startsWith("audio/");
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                values.put(
                    MediaStore.MediaColumns.RELATIVE_PATH,
                    (audio ? Environment.DIRECTORY_MUSIC : Environment.DIRECTORY_MOVIES) + "/ReelVault"
                );
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri collection = audio
                    ? MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                    : MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                Uri uri = resolver.insert(collection, values);
                if (uri == null) {
                    throw new java.io.IOException("Could not create gallery entry");
                }
                try (InputStream in = new FileInputStream(path);
                     OutputStream os = resolver.openOutputStream(uri)) {
                    if (os == null) {
                        throw new java.io.IOException("Could not open gallery file");
                    }
                    byte[] buf = new byte[256 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        os.write(buf, 0, n);
                    }
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(uri, done, null, null);
                out.put("saved", true);
                call.resolve(out);
            } catch (Throwable t) {
                call.reject(t.getMessage() == null ? t.toString() : t.getMessage());
            }
        });
    }
}
