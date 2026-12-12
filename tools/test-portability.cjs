const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'host/DesktopHost.cs'),'utf8');
const method=source.slice(source.indexOf('    void RefreshScreenBounds()'),source.indexOf('    void PollForeground()'));
const sizing=source.slice(source.indexOf('        float s = Native.GetDpiForSystem()'),source.indexOf('        BackColor = Color.White;',source.indexOf('class SettingsForm')));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'deskland-portability-'));
const code=`using System;using System.Drawing;
static class Screen {public static Display PrimaryScreen=new Display();public class Display {public Rectangle Bounds,WorkingArea;}}
static class Log {public static void Write(string s){}}
static class Json {public static object Obj(params object[] v){return v;}public static string Stringify(object v){return "screen";}}
static class Native {
 public struct RECT {public int Left,Top,Right,Bottom;}
 public struct POINT {public int X,Y;}
 public const uint SWP_NOZORDER=4,SWP_NOACTIVATE=16,SWP_SHOWWINDOW=64,SWP_FRAMECHANGED=32;
 public static RECT actual;public static int writes;public static Point parent=new Point(-300,80);
 public static uint dpi=96;public static uint GetDpiForSystem(){return dpi;}
 public static bool IsWindow(IntPtr h){return true;}
 public static bool GetWindowRect(IntPtr h,out RECT r){r=actual;return true;}
 public static bool ScreenToClient(IntPtr h,ref POINT p){p.X-=parent.X;p.Y-=parent.Y;return true;}
 public static bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags){
  if((flags&(SWP_NOACTIVATE|SWP_NOZORDER))!=(SWP_NOACTIVATE|SWP_NOZORDER))throw new Exception("Recovery may not activate or reorder windows");
  actual=new RECT{Left=x+parent.X,Top=y+parent.Y,Right=x+parent.X+w,Bottom=y+parent.Y+height};writes++;return true;
 }
}
class SettingsSizing : System.Windows.Forms.Form {public SettingsSizing(){${sizing}}}
class Test {
 bool shuttingDown=false,IsHandleCreated=true;IntPtr parentHwnd=new IntPtr(2),Handle=new IntPtr(1);Rectangle screen;
 public Action<string> ScreenChanged;
 ${method}
 static void Main(){try{
  var t=new Test();int messages=0;t.ScreenChanged=s=>messages++;
  foreach(var bounds in new[]{new Rectangle(0,0,1366,768),new Rectangle(0,0,1920,1080),new Rectangle(0,0,3840,2160),new Rectangle(-1080,0,1080,1920)}){
   Screen.PrimaryScreen.Bounds=bounds;t.RefreshScreenBounds();
   if(Native.actual.Left!=bounds.Left||Native.actual.Top!=bounds.Top||Native.actual.Right!=bounds.Right||Native.actual.Bottom!=bounds.Bottom)throw new Exception("Screen-specific recovery failed: "+bounds);
   int before=Native.writes;for(int i=0;i<100;i++)t.RefreshScreenBounds();if(Native.writes!=before)throw new Exception("Unchanged screen was repositioned");
   Native.actual.Bottom=bounds.Top+bounds.Height/2;t.RefreshScreenBounds();if(Native.actual.Bottom!=bounds.Bottom)throw new Exception("Half-height recovery failed");
  }
  if(messages!=8)throw new Exception("Settings preview did not receive recovered dimensions");
  foreach(uint dpi in new uint[]{96,144,192})foreach(var size in new[]{new Size(1366,728),new Size(1920,1040),new Size(1080,1880)}){
   Screen.PrimaryScreen.WorkingArea=new Rectangle(Point.Empty,size);Native.dpi=dpi;
   using(var window=new SettingsSizing())if(window.Width>size.Width||window.Height>size.Height||window.MinimumSize.Width>size.Width||window.MinimumSize.Height>size.Height)throw new Exception("Settings overflow the work area at DPI "+dpi);
  }
  Console.WriteLine("PASS: laptop, full-HD, 4K, portrait/negative origin, parent offsets, half-height recovery, no idle repositioning and settings at 100/150/200% DPI");
 }catch(Exception error){Console.WriteLine("FAIL: "+error.Message);Environment.ExitCode=1;}}
}`;
fs.writeFileSync(path.join(dir,'test.cs'),code);
const exe=path.join(dir,'test.exe');
const built=spawnSync(path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/out:'+exe,path.join(dir,'test.cs')],{encoding:'utf8'});
assert.equal(built.status,0,built.stdout+built.stderr);
const run=spawnSync(exe,[],{encoding:'utf8'});process.stdout.write(run.stdout+run.stderr);assert.equal(run.status,0);

const settings=fs.readFileSync(path.join(root,'prototype/settings.html'),'utf8');
const mock=settings.slice(settings.indexOf('function mockHost()'),settings.indexOf("\nfetch('themes.json')"));
const css=settings.slice(settings.indexOf('function screenCss()'),settings.indexOf('function layoutPreview()'));
for(const [width,height,dpr] of [[1366,768,1],[2560/1.5,1440/1.5,1.5],[1080,1920,1]]){
 const messages=[],context=vm.createContext({window:{devicePixelRatio:dpr,screen:{width,height}},state:{params:{},screen:{w:2560,h:1440}},location:{search:''},browserLang:()=> 'en',onHost:m=>messages.push(m),URLSearchParams});
 vm.runInContext(css+mock+';mockHost()',context);
 const init=messages.find(m=>m.t==='init'),icons=messages.find(m=>m.t==='icons');
 assert.equal(init.screen.w,width*dpr);assert.equal(init.screen.h,height*dpr);
 assert(icons.r.every(r=>r[2]<=width*dpr&&r[3]<=height*dpr),'demo icons fit the detected screen');
 assert.equal(vm.runInContext('screenCss().w',context),2560/dpr,'preview keeps fractional CSS dimensions');
}
const tracked=spawnSync('git',['ls-files','host','prototype','tools','third_party/KuroCat'],{cwd:root,encoding:'utf8'});
assert.equal(tracked.status,0);
for(const file of tracked.stdout.trim().split('\n')){
 if(!/\.(cs|js|mjs|cjs|ts|rs|ps1|py|nsi|html|json)$/.test(file))continue;
 const content=fs.readFileSync(path.join(root,file),'utf8');
 for(const match of content.matchAll(/[A-Za-z]:[\\/]+Users[\\/]+([^\\/\r\n"']+)/gi))
  assert(/^(<|&lt;)/.test(match[1]),file+' embeds a personal user directory');
}
console.log('PASS: browser screen detection, bounded demo icons, fractional DPI and no personal paths in runtime/build sources');
