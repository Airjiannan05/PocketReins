package app.connect.remote;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.concurrent.ConcurrentHashMap;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String PAGE = ORIGIN + "/index.html";
    private static final String ALIAS = "connect.device.v1";
    private static WeakReference<MainActivity> current=new WeakReference<>(null);
    private static final int LARGEST = 50*1024*1024;
    /** Files shared from other apps, readable by the page under a number of their own. */
    private final ConcurrentHashMap<String,Uri> shared=new ConcurrentHashMap<>();
    private int sharedCount;
    private WebView web;
    private FrameLayout root;
    private PermissionRequest pendingCamera;
    private NotificationManager notices;
    private ValueCallback<Uri[]> picking;
    private Uri target;
    private OutputStream output;

    @Override protected void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        // What was shared before must not arrive again when the system restores the app.
        if (bundle!=null || (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY)!=0) setIntent(new Intent());
        root = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        notices = getSystemService(NotificationManager.class);
        prepareNotices(this);
        web = new WebView(this);
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setDomStorageEnabled(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(false);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request) {
                return !PAGE.equals(request.getUrl().toString());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith(ORIGIN+"/shared/")) {
                    Uri uri=shared.remove(url.substring(ORIGIN.length()+8));
                    try {
                        InputStream in=uri==null ? null : getContentResolver().openInputStream(uri);
                        if (in!=null) return new WebResourceResponse("application/octet-stream",null,new Limited(in,LARGEST+1));
                    } catch (Exception ignored) {}
                    return new WebResourceResponse("text/plain","utf-8",404,"Not Found",null,new ByteArrayInputStream(new byte[0]));
                }
                if (url.startsWith(ORIGIN+"/")) {
                    String file = url.substring(ORIGIN.length()+1);
                    if (file.matches("[A-Za-z0-9._-]+\\.(js|css|html|svg|woff2)")) {
                        if (file.endsWith(".woff2")) {
                            try {return new WebResourceResponse("font/woff2",null,getAssets().open(file));}
                            catch (IOException ignored) {}
                        }
                        String type = file.endsWith(".js") ? "application/javascript" :
                            file.endsWith(".css") ? "text/css" : file.endsWith(".svg") ? "image/svg+xml" : "text/html";
                        try {return new WebResourceResponse(type,"utf-8",getAssets().open(file));}
                        catch (IOException ignored) {}
                    }
                }
                return new WebResourceResponse("text/plain","utf-8",403,"Forbidden",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest req) {
                if (!(ORIGIN+"/").equals(req.getOrigin().toString()) ||
                    !Arrays.asList(req.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) ||
                    pendingCamera != null) {
                    req.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED) {
                    req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    pendingCamera=req;
                    requestPermissions(new String[]{Manifest.permission.CAMERA},1);
                }
            }
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> done,FileChooserParams params) {
                if (picking!=null) picking.onReceiveValue(null);
                picking=done;
                String[] types=params.getAcceptTypes();
                String type=types.length==1 && "image/*".equals(types[0]) ? "image/*" : "*/*";
                try {
                    startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(type).putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true),10);
                } catch (ActivityNotFoundException e) {
                    picking=null;
                    done.onReceiveValue(null);
                }
                return true;
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest req) {
                if (pendingCamera==req) pendingCamera=null;
            }
        });
        web.addJavascriptInterface(new Device(),"ConnectNative");
        root.addView(web);
        paint();
        setContentView(root);
        web.loadUrl(PAGE);
        current=new WeakReference<>(this);
    }
    /** Ends a stream early: how large a shared file is, only its app knows. */
    private static final class Limited extends java.io.FilterInputStream {
        private int left;
        Limited(InputStream in,int most) {super(in);left=most;}
        @Override public int read() throws IOException {
            if (left<=0) return -1;
            int b=super.read();
            if (b>=0) left--;
            return b;
        }
        @Override public int read(byte[] to,int at,int n) throws IOException {
            if (left<=0) return -1;
            int got=super.read(to,at,Math.min(n,left));
            if (got>0) left-=got;
            return got;
        }
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (!isShare(intent)) return;
        setIntent(intent);
        web.evaluateJavascript("window.received && window.received()",null);
    }
    private static boolean isShare(Intent intent) {
        return Intent.ACTION_SEND.equals(intent.getAction()) || Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction());
    }
    @Override public void onConfigurationChanged(Configuration now) {
        super.onConfigurationChanged(now);
        paint();
        web.evaluateJavascript("window.theme && window.theme.draw()",null);
    }
    private boolean night() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;
    }
    /** The frame around the page and the system bars. The page draws itself. */
    @SuppressWarnings("deprecation")
    private void paint() {
        String choice=getSharedPreferences("connect",MODE_PRIVATE).getString("theme","auto");
        boolean dark="dark".equals(choice) || "auto".equals(choice) && night();
        int background=dark ? Color.rgb(18,19,28) : Color.rgb(247,248,252);
        getWindow().setStatusBarColor(background);
        getWindow().setNavigationBarColor(background);
        getWindow().getDecorView().setSystemUiVisibility(dark ? 0 :
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        root.setBackgroundColor(background);
        web.setBackgroundColor(background);
    }
    /** Until the user chooses, the app follows the phone: Chinese on a Chinese phone, English on any other. */
    static String language(Context context) {
        String own="zh".equals(java.util.Locale.getDefault().getLanguage()) ? "zh" : "en";
        return context.getSharedPreferences("connect",MODE_PRIVATE).getString("language",own);
    }
    static String say(Context context,String chinese,String english) {
        return "en".equals(language(context)) ? english : chinese;
    }
    /** Also renames the channel when the language changes. */
    static void prepareNotices(Context context) {
        NotificationManager all=context.getSystemService(NotificationManager.class);
        all.createNotificationChannel(new NotificationChannel("status",say(context,"任务状态","Task status"),NotificationManager.IMPORTANCE_DEFAULT));
        all.createNotificationChannel(new NotificationChannel("ask",say(context,"需要你确认","Needs your approval"),NotificationManager.IMPORTANCE_HIGH));
        NotificationChannel link=new NotificationChannel("link",say(context,"后台连接","Background connection"),NotificationManager.IMPORTANCE_LOW);
        link.setShowBadge(false);
        all.createNotificationChannel(link);
    }
    static void installResult(String text) {
        MainActivity a=current.get();
        if (a!=null && !a.isDestroyed())
            a.web.evaluateJavascript("window.installResult && window.installResult("+org.json.JSONObject.quote(text)+")",null);
    }

    @Override public void onRequestPermissionsResult(int id,String[] names,int[] results) {
        super.onRequestPermissionsResult(id,names,results);
        if (id==1 && pendingCamera!=null) {
            if (results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED) {
                pendingCamera.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else pendingCamera.deny();
            pendingCamera=null;
        }
        if (id==2 && notices.areNotificationsEnabled()) web.evaluateJavascript("window.noticesAllowed && window.noticesAllowed()",null);
    }

    @Override protected void onActivityResult(int id,int result,Intent data) {
        super.onActivityResult(id,result,data);
        if (id==10 && picking!=null) {
            Uri[] uris=null;
            if (result==RESULT_OK && data!=null) {
                ClipData clip=data.getClipData();
                if (clip!=null) {
                    uris=new Uri[clip.getItemCount()];
                    for (int i=0;i<uris.length;i++) uris[i]=clip.getItemAt(i).getUri();
                } else if (data.getData()!=null) uris=new Uri[]{data.getData()};
            }
            // Only documents handed over by a provider, never a path into this app's own storage.
            if (uris!=null) for (Uri uri : uris) if (uri==null || !"content".equals(uri.getScheme())) {uris=null;break;}
            picking.onReceiveValue(uris);
            picking=null;
        } else if (id==11) {
            boolean ok=false;
            synchronized (this) {
                if (result==RESULT_OK && data!=null && data.getData()!=null) {
                    target=data.getData();
                    try {output=getContentResolver().openOutputStream(target,"w");ok=output!=null;}
                    catch (Exception ignored) {}
                }
            }
            web.evaluateJavascript("window.fileReady && window.fileReady("+ok+")",null);
        }
    }
    private synchronized boolean finishFile(boolean keep) {
        boolean ok=output!=null;
        try {if (output!=null) output.close();} catch (IOException e) {ok=false;}
        if ((!keep || !ok) && target!=null) {
            try {DocumentsContract.deleteDocument(getContentResolver(),target);} catch (Exception ignored) {}
        }
        output=null;
        target=null;
        return ok;
    }

    private static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey)store.getKey(ALIAS,null);
        KeyGenerator gen = KeyGenerator.getInstance("AES","AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return gen.generateKey();
    }

    public final class Device {
        private final SharedPreferences prefs = getSharedPreferences("connect",MODE_PRIVATE);
        @JavascriptInterface public boolean save(String value) {
            if (value==null || value.length()>4096) return false;
            try {
                Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE,key());
                byte[] sealed=cipher.doFinal(value.getBytes("UTF-8"));
                return prefs.edit().putString("iv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP))
                    .putString("blob",Base64.encodeToString(sealed,Base64.NO_WRAP)).commit();
            } catch (Exception e) {return false;}
        }
        @JavascriptInterface public String read() {
            if (!prefs.contains("blob")) return "";
            try {
                Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
                byte[] iv=Base64.decode(prefs.getString("iv",""),Base64.NO_WRAP);
                cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,iv));
                byte[] data=Base64.decode(prefs.getString("blob",""),Base64.NO_WRAP);
                return new String(cipher.doFinal(data),"UTF-8");
            } catch (Exception e) {return "invalid";}
        }
        @JavascriptInterface public String language() {return MainActivity.language(MainActivity.this);}
        @JavascriptInterface public void setLanguage(String to) {
            if (!"zh".equals(to) && !"en".equals(to)) return;
            prefs.edit().putString("language",to).apply();
            prepareNotices(MainActivity.this);
            runOnUiThread(()->LinkService.refresh(MainActivity.this));
        }
        @JavascriptInterface public boolean night() {return MainActivity.this.night();}
        @JavascriptInterface public String theme() {return prefs.getString("theme","auto");}
        @JavascriptInterface public void setTheme(String to) {
            if (!"auto".equals(to) && !"light".equals(to) && !"dark".equals(to)) return;
            prefs.edit().putString("theme",to).apply();
            runOnUiThread(MainActivity.this::paint);
        }
        /** What another app has just shared, once: text, and files that the page then reads by number. */
        @JavascriptInterface public String shared() {
            Intent intent;
            synchronized (MainActivity.this) {
                intent=getIntent();
                if (intent==null || !isShare(intent)) return "";
                setIntent(new Intent());
            }
            try {
                org.json.JSONObject all=new org.json.JSONObject();
                CharSequence text=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                String title=intent.getStringExtra(Intent.EXTRA_SUBJECT),said=text==null ? "" : text.toString();
                // A browser shares the address as the text and the title of the page as the subject.
                if (!said.isEmpty() && title!=null && !said.contains(title)) said=title+"\n"+said;
                all.put("text",said);
                ArrayList<Uri> uris=new ArrayList<>();
                if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                    ArrayList<Uri> many=intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                    if (many!=null) uris.addAll(many);
                } else {
                    Uri one=intent.getParcelableExtra(Intent.EXTRA_STREAM);
                    if (one!=null) uris.add(one);
                }
                org.json.JSONArray files=new org.json.JSONArray();
                shared.clear();
                for (Uri uri : uris) {
                    // Only documents handed over by a provider, never a path into this app's own storage.
                    if (uri==null || !"content".equals(uri.getScheme()) || files.length()>10) continue;
                    files.put(describe(uri));
                }
                return all.put("files",files).toString();
            } catch (Exception e) {return "";}
        }
        private org.json.JSONObject describe(Uri uri) throws org.json.JSONException {
            String name=null,type=null;
            long size=0;
            try (Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)) {
                if (c!=null && c.moveToFirst()) {
                    int n=c.getColumnIndex(OpenableColumns.DISPLAY_NAME),s=c.getColumnIndex(OpenableColumns.SIZE);
                    if (n>=0) name=c.getString(n);
                    if (s>=0 && !c.isNull(s)) size=c.getLong(s);
                }
            } catch (RuntimeException ignored) {}
            try {type=getContentResolver().getType(uri);} catch (RuntimeException ignored) {}
            if (name==null || name.isEmpty()) {
                String end=type==null ? null : MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
                name="shared."+(end==null ? "bin" : end);
            }
            String id=String.valueOf(++sharedCount);
            shared.put(id,uri);
            return new org.json.JSONObject().put("id",id).put("name",name).put("size",size).put("type",type==null ? "" : type);
        }
        @JavascriptInterface public boolean clear() {
            try {
                KeyStore store=KeyStore.getInstance("AndroidKeyStore");
                store.load(null);
                store.deleteEntry(ALIAS);
                runOnUiThread(()->LinkService.end(MainActivity.this));
                notices.cancelAll();
                // Only the pairing goes. The language and other choices stay.
                return prefs.edit().remove("iv").remove("blob").commit();
            } catch (Exception e) {return false;}
        }
        // Saving: the user picks the place, then the page hands over the content piece by piece.
        @JavascriptInterface public boolean createFile(String name) {
            if (name==null || name.isEmpty() || name.length()>200) return false;
            finishFile(false);
            String type=MimeTypeMap.getSingleton().getMimeTypeFromExtension(
                name.substring(name.lastIndexOf('.')+1).toLowerCase(java.util.Locale.ROOT));
            Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type==null ? "application/octet-stream" : type).putExtra(Intent.EXTRA_TITLE,name);
            runOnUiThread(()->{
                try {startActivityForResult(intent,11);}
                catch (ActivityNotFoundException e) {web.evaluateJavascript("window.fileReady && window.fileReady(false)",null);}
            });
            return true;
        }
        @JavascriptInterface public boolean writeFile(String data) {
            synchronized (MainActivity.this) {
                if (output==null) return false;
                try {output.write(Base64.decode(data,Base64.DEFAULT));return true;}
                catch (Exception e) {return false;}
            }
        }
        @JavascriptInterface public boolean closeFile(boolean keep) {return finishFile(keep);}
        // Updating: the page fetches the package from the computer. Android accepts it only with this app's signature.
        private long versionCode() throws PackageManager.NameNotFoundException {
            return getPackageManager().getPackageInfo(getPackageName(),0).getLongVersionCode();
        }
        @JavascriptInterface public String version() {
            try {
                return "{\"code\":"+versionCode()+",\"name\":"+
                    org.json.JSONObject.quote(getPackageManager().getPackageInfo(getPackageName(),0).versionName)+"}";
            } catch (PackageManager.NameNotFoundException e) {return "{}";}
        }
        @JavascriptInterface public boolean canInstall() {return getPackageManager().canRequestPackageInstalls();}
        @JavascriptInterface public void allowInstall() {
            runOnUiThread(()->{
                try {startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())));}
                catch (ActivityNotFoundException e) {installResult("请在系统设置中允许 PocketReins 安装未知应用");}
            });
        }
        @JavascriptInterface public boolean beginUpdate() {
            finishFile(false);
            synchronized (MainActivity.this) {
                try {output=new FileOutputStream(new File(getCacheDir(),"update.apk"));return true;}
                catch (IOException e) {return false;}
            }
        }
        // Returns an empty string once the system has taken over, otherwise the reason.
        @JavascriptInterface public String installUpdate(String sha256) {
            File file=new File(getCacheDir(),"update.apk");
            byte[] buffer=new byte[65536];
            try {
                if (!finishFile(true)) return "写入失败，请检查手机存储空间";
                MessageDigest digest=MessageDigest.getInstance("SHA-256");
                try (InputStream in=new FileInputStream(file)) {
                    for (int n;(n=in.read(buffer))>0;) digest.update(buffer,0,n);
                }
                StringBuilder hex=new StringBuilder();
                for (byte b : digest.digest()) hex.append(String.format("%02x",b));
                if (!hex.toString().equals(sha256)) return "更新包校验失败，请重试";
                PackageInfo next=getPackageManager().getPackageArchiveInfo(file.getPath(),0);
                if (next==null || !getPackageName().equals(next.packageName) || next.getLongVersionCode()<=versionCode())
                    return "电脑提供的不是新版 PocketReins";
                PackageInstaller installer=getPackageManager().getPackageInstaller();
                for (PackageInstaller.SessionInfo old : installer.getMySessions()) {
                    try {installer.abandonSession(old.getSessionId());} catch (RuntimeException ignored) {}
                }
                PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(getPackageName());
                params.setSize(file.length());
                // Android may still ask, and does so the first time.
                if (Build.VERSION.SDK_INT>=31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                int id=installer.createSession(params);
                try (PackageInstaller.Session session=installer.openSession(id)) {
                    try (InputStream in=new FileInputStream(file);OutputStream out=session.openWrite("connect",0,file.length())) {
                        for (int n;(n=in.read(buffer))>0;) out.write(buffer,0,n);
                        session.fsync(out);
                    }
                    // The system adds the result to this intent, so it must stay changeable. It names one private receiver.
                    session.commit(PendingIntent.getBroadcast(MainActivity.this,id,new Intent(MainActivity.this,InstallReceiver.class),
                        PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT>=31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
                }
                return "";
            } catch (Exception e) {return "无法安装更新: "+e.getMessage();}
            finally {file.delete();}
        }
        @JavascriptInterface public boolean notificationsEnabled() {
            return notices.areNotificationsEnabled();
        }
        @JavascriptInterface public void requestNotifications() {
            runOnUiThread(()->{
                if (Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},2);
                else startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()));
            });
        }
        // The connection in the background: the user's choice, and what the page reports about it.
        @JavascriptInterface public boolean keeps() {return prefs.getBoolean("keep",true);}
        @JavascriptInterface public void setKeeps(boolean on) {
            prefs.edit().putBoolean("keep",on).apply();
            if (!on) runOnUiThread(()->LinkService.end(MainActivity.this));
        }
        @JavascriptInterface public void linked(boolean online) {
            if (keeps() && notificationsEnabled()) runOnUiThread(()->LinkService.keep(MainActivity.this,!online));
        }
        @JavascriptInterface public void openBattery() {
            runOnUiThread(()->startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()))));
        }
        /** Back in the app, its news are no longer news. */
        @JavascriptInterface public void seen() {for (int id : new int[]{1,3,4}) notices.cancel(id);}
        /** What happened, without any content: "ask", "round" or "done". */
        @JavascriptInterface public void notify(String kind) {
            if (!notificationsEnabled()) return;
            boolean ask="ask".equals(kind),round="round".equals(kind);
            Intent open = new Intent(MainActivity.this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent action=PendingIntent.getActivity(MainActivity.this,0,open,PendingIntent.FLAG_IMMUTABLE);
            notices.notify(ask ? 3 : round ? 4 : 1,new Notification.Builder(MainActivity.this,ask ? "ask" : "status")
                .setSmallIcon(android.R.drawable.stat_notify_chat).setContentTitle("PocketReins")
                .setContentText(ask ? say(MainActivity.this,"有一项操作需要你确认","A task needs your approval") :
                    round ? say(MainActivity.this,"圆桌会议讨论完了，打开查看","The round table is done. Open to see it") :
                    say(MainActivity.this,"任务已结束，打开查看","A task has ended. Open to see it")).setAutoCancel(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(action).build());
        }
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("window.goBack && window.goBack()",handled->{
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }
    @Override protected void onDestroy() {
        finishFile(false);
        // The connection lives in this page and ends with it.
        LinkService.end(this);
        web.removeJavascriptInterface("ConnectNative");
        web.destroy();
        super.onDestroy();
    }
}
