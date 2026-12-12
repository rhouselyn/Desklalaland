using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
static class Json {
 static readonly JavaScriptSerializer serializer=new JavaScriptSerializer { MaxJsonLength=20*1024*1024 };
 public static object Parse(string s){return serializer.DeserializeObject(s);}
 public static string Stringify(object v){return serializer.Serialize(v);}
 public static Dictionary<string,object> Obj(params object[] p){var d=new Dictionary<string,object>();for(int i=0;i<p.Length;i+=2)d[(string)p[i]]=p[i+1];return d;}
}
static class Log {public static string DataDir=Path.Combine(Path.GetTempPath(),"deskland-trail-test-"+Guid.NewGuid().ToString("N"));public static void Write(string s){Console.WriteLine(s);}}
static class Settings { public static Dictionary<string,object> Trail=DesktopTrails.Defaults(); }
class TrailTests {
 static void Check(bool v,string message){if(!v)throw new Exception(message);}
 [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")]static extern int GetWindowLong(IntPtr h,int n);
 [DllImport("user32.dll")]static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,IntPtr l);
 static object Field(object o,string name){return o.GetType().GetField(name,BindingFlags.NonPublic|BindingFlags.Instance).GetValue(o);}
 [STAThread]static void Main(string[] args){try{Run(args);}catch(Exception ex){Console.WriteLine(ex.GetType().FullName);Console.WriteLine(ex.Message);Console.WriteLine(ex.StackTrace);Environment.ExitCode=1;}}
 static void Run(string[] args){
  Application.EnableVisualStyles();
  var pacer=new TrailFramePacer();double now=0;int draws=0;
  Action<double,double,double> drive=(duration,gap,cost)=>{double end=now+duration;for(;now<end;now+=gap)if(pacer.Ready(now)){draws++;pacer.Record(now,cost);}};
  drive(1000,1000.0/144,2);Check(pacer.FrameRate==60&&draws>=59&&draws<=61,"144Hz input caps composites at 60/s");
  drive(1800,50,36);Check(pacer.FrameRate<=20,"measured render cost and delayed ticks reduce frame rate");
  int reduced=pacer.FrameRate;drive(500,1000.0/60,2);Check(pacer.FrameRate==reduced,"short recovery cannot oscillate frame rate");
  drive(18000,1000.0/60,2);Check(pacer.FrameRate==60,"sustained headroom restores 60fps");
  now+=1000;drive(200,1000.0/60,2);Check(pacer.FrameRate==60,"idle gap does not reduce frame rate");
  Check(DesktopTrails.Valid("rate",60)&&!DesktopTrails.Valid("asset","../x")&&!DesktopTrails.Valid("rate",61)&&!DesktopTrails.Valid("opacity",Double.NaN),"validate new bounds");
  Check(Equals(DesktopTrails.Restore(Json.Obj("size",120,"enabled",1,"bogus",1))["follow"],0),"legacy settings retain defaults");
  Settings.Trail["enabled"]=1;Settings.Trail["rate"]=60;Settings.Trail["spacing"]=0;
  using(var trails=new DesktopTrails(args[0])){
   Check((string)Field(trails,"error")=="","built-in atlas loads");
   var step=typeof(DesktopTrails).GetMethod("Step",BindingFlags.NonPublic|BindingFlags.Instance);
   Action<double,float,float> move=(time,x,y)=>step.Invoke(trails,new object[]{time,new PointF(x,y)});
   move(0,100,100);for(int i=1;i<=30;i++)move(i*1000.0/60,100+i*4,100);
   var sprites=(IList)Field(trails,"sprites");Check(sprites.Count==30,"60 stamps/s without a half-rate cadence");
   var sprite=(TrailSprite)sprites[0];var overlay=(Form)Field(trails,"overlay");var firstFrame=((List<TrailFrame>)Field(trails,"frames"))[sprite.Frame];Check(firstFrame.Width==80&&firstFrame.Height==80,"actual pixel size");
   Check(Math.Abs(sprite.X-104)<1&&Math.Abs(sprite.Y-100)<1,"stamp centered on cursor");
   Check(overlay.Left==64&&overlay.Top==60,"native overlay bounds use centered stamps");
   var pixels=(Bitmap)Field(overlay,"surface");int visiblePixels=0;for(int y=0;y<80;y+=2)for(int x=0;x<190;x+=2)if(pixels.GetPixel(x,y).A>0)visiblePixels++;
   Check(visiblePixels>100,"premultiplied native alpha blit contains visible sprite pixels");
   pixels.Save(Path.Combine(args[0],"..","host","bin","trail-native-check.png"),System.Drawing.Imaging.ImageFormat.Png);
   int frozen=sprite.Frame;move(650,220,100);Check(sprite.Frame==frozen,"born frame remains static");
   Check(((TrailSprite)sprites[sprites.Count-1]).Frame!=frozen,"subsequent stamps advance media timeline");
   Check((GetWindowLong(overlay.Handle,-20)&0x8080020)==0x8080020,"layered, no-activate and click-through");
   Check(SendMessage(overlay.Handle,0x84,IntPtr.Zero,IntPtr.Zero)==new IntPtr(-1),"hit test is transparent");
   Check(GetForegroundWindow()!=overlay.Handle,"does not steal focus");
   var reused=overlay.Handle;move(1600,220,100);Check(sprites.Count==0,"stationary stamps expire");
   Check(((Stack<TrailSprite>)Field(trails,"pool")).Count==30,"expired stamps remain reusable");
   Settings.Trail["follow"]=1;move(1620,230,100);var follower=(TrailSprite)sprites[0];double initial=follower.X;
   for(int i=1;i<=18;i++)move(1620+i*16,230,100+i*4);
   Check(follower.X>initial&&Math.Abs(follower.Y-100)<.001,"cursor turn cannot redirect an existing stamp");
   Check(follower.Vx<25,"birth speed decays quickly");
   move(3000,230,172);Check(sprites.Count==0,"followers also expire");
   Settings.Trail["follow"]=0;
   var stampCapacity=((Stack<TrailSprite>)Field(trails,"pool")).Count;
   var watch=System.Diagnostics.Stopwatch.StartNew();
   for(int i=1;i<=240;i++)move(3000+i*1000.0/60,400+i%400,300);
   double renderMs=watch.Elapsed.TotalMilliseconds/240;
   Check(sprites.Count>=47&&sprites.Count<=49,"60Hz density remains near rate times lifetime");
   Check(overlay.Handle==reused,"steady motion uses one native overlay");
   Console.WriteLine("Native 60Hz simulation: "+renderMs.ToString("F2")+" ms/step, "+"one native overlay");
   trails.Apply();sprites=(IList)Field(trails,"sprites");var slowPacer=(TrailFramePacer)Field(trails,"pacer");
   move(0,100,100);
   for(int i=1;i<=180;i++){double at=i*1000.0/60;move(at,100+i*4,100);slowPacer.Record(at,80);}
   Check(slowPacer.FrameRate<=20&&sprites.Count>=47&&sprites.Count<=49,"adaptive composition preserves 60Hz birth density: fps="+slowPacer.FrameRate+", stamps="+sprites.Count);
   move(5000,820,100);Check(sprites.Count==0,"slow rendering still expires stamps by wall time");
   trails.Suspend(true);Check(!((Timer)Field(trails,"timer")).Enabled&&((IList)Field(trails,"frames")).Count==0,"pause releases frames/windows");trails.Suspend(false);
   var imported=(Dictionary<string,object>)Json.Parse(File.ReadAllText(Path.Combine(args[0],"trails","bird-close.json")));imported["png"]="data:image/png;base64,"+Convert.ToBase64String(File.ReadAllBytes(Path.Combine(args[0],"trails","bird-close.png")));trails.Import(imported);
   string custom=(string)Settings.Trail["asset"];Check(custom.StartsWith("custom-")&&File.Exists(Path.Combine(DesktopTrails.DataDir,custom+".png")),"native import persists atlas");
   using(var reopened=new DesktopTrails(args[0]))Check(reopened.Message().Contains(custom)&&Equals(Field(reopened,"error"),""),"saved custom library reloads");
   trails.Apply();Check((string)Field(trails,"error")=="","imported frames load");trails.Delete(custom);Check(Equals(Settings.Trail["asset"],"bird-dance"),"delete resets selection");
   trails.Import(Json.Obj("png","bad"));Check((string)Field(trails,"error")=="trailDecodeError","invalid import is recoverable");
  }
  Directory.Delete(Log.DataDir,true);Console.WriteLine("PASS: native cached render, static frame sequence, 60Hz emission, centered alpha windows, pooling, independent inertial glide, fade, pause, import/delete and validation");
 }
}
