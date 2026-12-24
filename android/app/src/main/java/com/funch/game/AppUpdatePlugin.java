package com.funch.game;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The app update (src/platform/appUpdate.ts): reads the installed versionCode, fetches
 * latest.json (and content-server files, fetchBytes), downloads the APK into the cache checking
 * its SHA-256, and opens Android's installer on it. Android asks the player to confirm every
 * install; nothing installs silently. Only https addresses are fetched. Downloads run on their
 * own thread, never the UI thread. fetchText and fetchBytes also hand over the answer's HTTP Date
 * ("date", ms since the epoch, 0 when it had none): the game's clock for season events learns the
 * server's time from it (src/platform/serverClock.ts).
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    private static final int CONNECT_MS = 15000;
    private static final int READ_MS = 30000;
    /** latest.json is a few hundred bytes; anything far larger is not it. */
    private static final int MAX_TEXT_BYTES = 64 * 1024;
    /** The largest content-server file fetchBytes hands over (a picture is a few hundred KB). */
    private static final int MAX_FILE_BYTES = 32 * 1024 * 1024;

    /** The end of a download's own file name, before it takes the APK's place. */
    private static final String PART = ".part";
    /** Counts the downloads: a newer one makes the one before it stop. */
    private final AtomicInteger downloads = new AtomicInteger();

    private File apkFile() {
        File dir = new File(getContext().getCacheDir(), "updates");
        dir.mkdirs();
        return new File(dir, "funch-update.apk");
    }

    private boolean canInstallNow() {
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    private HttpURLConnection open(String address) throws Exception {
        URL url = new URL(address);
        if (!"https".equals(url.getProtocol())) throw new IllegalArgumentException("only https");
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(CONNECT_MS);
        c.setReadTimeout(READ_MS);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("Cache-Control", "no-cache");
        int code = c.getResponseCode();
        if (code != 200) {
            c.disconnect();
            throw new IllegalStateException("HTTP " + code);
        }
        return c;
    }

    @PluginMethod
    public void info(PluginCall call) {
        try {
            PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            JSObject r = new JSObject();
            r.put("build", PackageInfoCompat.getLongVersionCode(pi));
            r.put("canInstall", canInstallNow());
            call.resolve(r);
        } catch (Exception e) {
            call.reject("could not read the installed version", e);
        }
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("value", canInstallNow());
        call.resolve(r);
    }

    /**
     * Fetches a content-server file (src/core/update.ts checks it against the manifest) and hands
     * it over as base64 ("data"), outside the WebView so the server needs no CORS rules, with the
     * answer's HTTP Date ("date", 0 when it had none).
     */
    @PluginMethod
    public void fetchBytes(PluginCall call) {
        String address = call.getString("url");
        if (address == null) {
            call.reject("no url");
            return;
        }
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = open(address);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                try (InputStream in = c.getInputStream()) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        if (out.size() > MAX_FILE_BYTES) throw new IllegalStateException("too large");
                    }
                }
                JSObject r = new JSObject();
                r.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                r.put("date", c.getDate());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("could not fetch " + address + ": " + e.getMessage(), e);
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    /** Fetches a small text file (latest.json): its UTF-8 text ("text") and HTTP Date ("date", 0 when none). */
    @PluginMethod
    public void fetchText(PluginCall call) {
        String address = call.getString("url");
        if (address == null) {
            call.reject("no url");
            return;
        }
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = open(address);
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                try (InputStream in = c.getInputStream()) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        if (out.size() > MAX_TEXT_BYTES) throw new IllegalStateException("too large");
                    }
                }
                JSObject r = new JSObject();
                r.put("text", new String(out.toByteArray(), StandardCharsets.UTF_8));
                r.put("date", c.getDate());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("could not fetch " + address + ": " + e.getMessage(), e);
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void download(PluginCall call) {
        String address = call.getString("url");
        String want = call.getString("sha256");
        if (address == null || want == null) {
            call.reject("no url or sha256");
            return;
        }
        int mine = downloads.incrementAndGet();
        new Thread(() -> {
            // Each download writes its own file, which takes the APK's place only once its hash is
            // right: two at a time (나중에 leaves one running) never mix into one APK.
            File file = apkFile();
            File part = new File(file.getParentFile(), file.getName() + "." + mine + PART);
            HttpURLConnection c = null;
            try {
                if (downloads.get() == mine) {
                    dropParts(file.getParentFile());
                    file.delete();
                }
                c = open(address);
                long total = c.getContentLengthLong();
                MessageDigest sha = MessageDigest.getInstance("SHA-256");
                long done = 0;
                int lastPct = -1;
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (downloads.get() != mine) throw new IllegalStateException("a newer download took over");
                        out.write(buf, 0, n);
                        sha.update(buf, 0, n);
                        done += n;
                        int pct = total > 0 ? (int) (done * 100 / total) : -1;
                        if (pct != lastPct) {
                            lastPct = pct;
                            JSObject p = new JSObject();
                            p.put("done", done);
                            p.put("total", total);
                            notifyListeners("progress", p);
                        }
                    }
                }
                StringBuilder hex = new StringBuilder();
                for (byte b : sha.digest()) hex.append(String.format("%02x", b));
                if (!hex.toString().equals(want)) {
                    call.reject("the download does not match its SHA-256");
                    return;
                }
                if (!part.renameTo(file)) throw new IllegalStateException("could not keep the download");
                call.resolve();
            } catch (Exception e) {
                call.reject("could not download " + address + ": " + e.getMessage(), e);
            } finally {
                part.delete();
                if (c != null) c.disconnect();
            }
        }).start();
    }

    /** Removes what stopped downloads left behind (the app was closed in the middle of one). */
    private static void dropParts(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) if (f.getName().endsWith(PART)) f.delete();
    }

    @PluginMethod
    public void install(PluginCall call) {
        File file = apkFile();
        if (!file.exists()) {
            call.reject("nothing downloaded");
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(uri, "application/vnd.android.package-archive");
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("could not open the installer: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("could not open the setting: " + e.getMessage(), e);
        }
    }
}
