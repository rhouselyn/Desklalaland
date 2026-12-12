using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// Cached static stamps, composited in one local click-through layer. No input hook.
sealed class DesktopTrails : IDisposable
{
    readonly string pageDir;
    public static string DataDir { get { return Path.Combine(Log.DataDir,"Trails"); } }
    readonly Timer timer=new Timer { Interval=15 };
    readonly List<TrailSprite> sprites=new List<TrailSprite>();
    readonly Stack<TrailSprite> pool=new Stack<TrailSprite>();
    readonly TrailOverlay overlay=new TrailOverlay();
    readonly TrailFramePacer pacer=new TrailFramePacer();
    readonly List<Dictionary<string,object>> catalog=new List<Dictionary<string,object>>();
    Bitmap atlas;int width,height,cols;int[] delays;PointF previous,emitted;bool hasPointer,hasEmitted,moving,suspended;
    double lastInput,nextEmit,mediaTime;
    readonly System.Diagnostics.Stopwatch clock=System.Diagnostics.Stopwatch.StartNew();
    readonly List<TrailFrame> frames=new List<TrailFrame>();
    string error="";
    public event Action Changed;
    public static Dictionary<string,object> Defaults(){return Json.Obj("enabled",0,"asset","bird-dance","rate",12,"size",80,"opacity",85,"speed",100,"life",800,"spacing",12,"follow",0);}
    public static bool Valid(string key,object value){
        if(key=="asset")return value is string&&System.Text.RegularExpressions.Regex.IsMatch((string)value,"^[a-zA-Z0-9-]{1,64}$");
        if(!(value is int))return false;int v=(int)value;
        switch(key){case "enabled":case "follow":return v==0||v==1;case "rate":return v>=1&&v<=60;case "size":return v>=24&&v<=256;case "opacity":return v>=5&&v<=100;case "speed":return v>=25&&v<=400;case "life":return v>=200&&v<=3000;case "spacing":return v>=0&&v<=100;default:return false;}
    }
    public static Dictionary<string,object> Restore(Dictionary<string,object> saved){var v=Defaults();if(saved!=null)foreach(var p in saved)if(Valid(p.Key,p.Value))v[p.Key]=p.Value;return v;}
    public DesktopTrails(string pageDir){this.pageDir=pageDir;Directory.CreateDirectory(DataDir);ReadCatalog(Path.Combine(pageDir,"trails"),true);ReadCatalog(DataDir,false);timer.Tick+=delegate{Tick();};Apply();}
    void ReadCatalog(string dir,bool builtin){
        if(!Directory.Exists(dir))return;
        foreach(string file in Directory.GetFiles(dir,"*.json"))try{
            var v=Json.Parse(File.ReadAllText(file)) as Dictionary<string,object>;
            string id=Path.GetFileNameWithoutExtension(file);if(v==null||!Valid("asset",id))continue;
            v["id"]=id;v["builtin"]=builtin;v["url"]=builtin?"trails/"+id+".png":"https://trails.local/"+id+".png";
            if(!File.Exists(Path.Combine(dir,id+".png")))continue;catalog.Add(v);
        }catch(Exception ex){Log.Write("读取尾影素材失败："+ex.Message);}
    }
    public string Message(){return Json.Stringify(Json.Obj("t","trailState","v",Settings.Trail,"assets",catalog,"error",error));}
    void Notify(){if(Changed!=null)Changed();}
    public void Suspend(bool value){if(suspended==value)return;suspended=value;Apply();}
    public void PreferenceChanged(string key){if(key=="enabled"||key=="asset"||key=="size")Apply();else Notify();}
    public void Apply(){
        timer.Stop();Clear();foreach(var f in frames)f.Dispose();frames.Clear();if(atlas!=null){atlas.Dispose();atlas=null;}error="";
        if(Equals(Settings.Trail["enabled"],1)&&!suspended)try{
            string id=(string)Settings.Trail["asset"];var item=catalog.Find(v=>Equals(v["id"],id));if(item==null)throw new InvalidDataException("asset");
            string assetPath=Path.Combine(Equals(item["builtin"],true)?Path.Combine(pageDir,"trails"):DataDir,id+".png");
            using(var source=new Bitmap(assetPath))atlas=new Bitmap(source);
            width=Convert.ToInt32(item["width"]);height=Convert.ToInt32(item["height"]);cols=Convert.ToInt32(item["cols"]);
            var list=(System.Collections.IEnumerable)item["delays"];var times=new List<int>();foreach(object d in list)times.Add(Convert.ToInt32(d));delays=times.ToArray();
            ValidateAtlas(atlas,width,height,cols,delays);
            for(int i=0;i<delays.Length;i++)frames.Add(new TrailFrame(atlas,new Rectangle(i%cols*width,i/cols*height,width,height),(int)Settings.Trail["size"]));
            atlas.Dispose();atlas=null;hasPointer=hasEmitted=moving=false;mediaTime=0;pacer.Reset();timer.Start();
        }catch(Exception ex){if(atlas!=null){atlas.Dispose();atlas=null;}error="trailDecodeError";Log.Write("载入尾影失败："+ex.Message);}
        Notify();
    }
    static void ValidateAtlas(Bitmap image,int w,int h,int c,int[] times){
        if(w<1||h<1||w>192||h>192||c<1||c>10||times.Length<1||times.Length>90||image.Width!=w*c||image.Height!=h*((times.Length+c-1)/c))throw new InvalidDataException("atlas");
        foreach(int d in times)if(d<20||d>60000)throw new InvalidDataException("duration");
    }
    public void Import(Dictionary<string,object> m){
        try{
            string png=m["png"] as string;if(png==null||!png.StartsWith("data:image/png;base64,")||png.Length>16*1024*1024)throw new InvalidDataException();
            int w=Convert.ToInt32(m["width"]),h=Convert.ToInt32(m["height"]),c=Convert.ToInt32(m["cols"]);var times=new List<int>();foreach(object d in (System.Collections.IEnumerable)m["delays"]){if(times.Count>=90)throw new InvalidDataException();times.Add(Convert.ToInt32(d));}
            byte[] data=Convert.FromBase64String(png.Substring(22));if(data.Length<24||BitConverter.ToUInt32(data,0)!=0x474e5089u||ReadBigEndian(data,16)<1||ReadBigEndian(data,16)>1920||ReadBigEndian(data,20)<1||ReadBigEndian(data,20)>17280||(long)ReadBigEndian(data,16)*ReadBigEndian(data,20)>4000000)throw new InvalidDataException();
            using(var stream=new MemoryStream(data))using(var image=new Bitmap(stream))ValidateAtlas(image,w,h,c,times.ToArray());
            string id="custom-"+Guid.NewGuid().ToString("N"),name=Convert.ToString(m["name"]);if(name.Length>60)name=name.Substring(0,60);
            var item=Json.Obj("name",name,"width",w,"height",h,"cols",c,"delays",times.ToArray());
            string path=Path.Combine(DataDir,id);File.WriteAllBytes(path+".png",data);File.WriteAllText(path+".json",Json.Stringify(item));
            item["id"]=id;item["builtin"]=false;item["url"]="https://trails.local/"+id+".png";catalog.Add(item);Settings.Trail["asset"]=id;Apply();
        }catch(Exception ex){error="trailDecodeError";Log.Write("导入尾影失败："+ex.Message);Notify();}
    }
    static int ReadBigEndian(byte[] b,int i){return (b[i]<<24)|(b[i+1]<<16)|(b[i+2]<<8)|b[i+3];}
    public void Delete(string id){var item=catalog.Find(v=>Equals(v["id"],id)&&Equals(v["builtin"],false));if(item==null)return;try{File.Delete(Path.Combine(DataDir,id+".json"));File.Delete(Path.Combine(DataDir,id+".png"));catalog.Remove(item);if(Equals(Settings.Trail["asset"],id))Settings.Trail["asset"]="bird-dance";Apply();}catch(Exception ex){error="trailDeleteError";Log.Write("删除尾影失败："+ex.Message);Notify();}}
    void Tick(){Step(clock.Elapsed.TotalMilliseconds,Cursor.Position);}
    static double Distance(PointF a,PointF b){return Math.Sqrt((a.X-b.X)*(a.X-b.X)+(a.Y-b.Y)*(a.Y-b.Y));}
    int FrameAt(double time){double total=0;foreach(int d in delays)total+=d;time=(time*(int)Settings.Trail["speed"]/100.0)%total;int i=0;while(i<delays.Length-1&&time>=delays[i])time-=delays[i++];return i;}
    void Recycle(int i){var s=sprites[i];sprites.RemoveAt(i);pool.Push(s);}
    // Separate input sampling from rendering so a delayed tick can fill the cursor path.
    void Step(double now,PointF cursor){
        if(!hasPointer){previous=cursor;lastInput=now;nextEmit=now;hasPointer=true;return;}
        double dt=Math.Max(0,now-lastInput);bool moved=cursor!=previous;
        int life=(int)Settings.Trail["life"];
        for(int i=sprites.Count-1;i>=0;i--)if(now-sprites[i].Born>=life)Recycle(i);
        if(moved){
            if(!moving)nextEmit=now;
            double interval=1000.0/(int)Settings.Trail["rate"];int count=0;
            nextEmit=Math.Max(nextEmit,now-interval*3);
            while(nextEmit<=now+.001&&count++<4){
                double f=Math.Max(0,Math.Min(1,(nextEmit-lastInput)/(dt>0?dt:1)));
                var point=new PointF((float)(previous.X+(cursor.X-previous.X)*f),(float)(previous.Y+(cursor.Y-previous.Y)*f));
                if(!hasEmitted||Distance(point,emitted)>=(int)Settings.Trail["spacing"]){
                    if(sprites.Count>=192)Recycle(0);
                    var s=pool.Count>0?pool.Pop():new TrailSprite();s.Born=nextEmit;s.X=point.X;s.Y=point.Y;s.Vx=(cursor.X-previous.X)/(dt>0?dt:1)*350;s.Vy=(cursor.Y-previous.Y)/(dt>0?dt:1)*350;s.Frame=FrameAt(mediaTime+dt*f);sprites.Add(s);
                    emitted=point;hasEmitted=true;
                }
                nextEmit+=interval;
            }
            mediaTime+=dt;
        }
        foreach(var s in sprites){double age=now-s.Born;
            if(Equals(Settings.Trail["follow"],1))s.Glide(Math.Max(0,now-Math.Max(now-dt,s.Born)));
            double opacity=255*(int)Settings.Trail["opacity"]/100.0*Math.Min(1,(life-age)/(life*.45));
            s.Alpha=(byte)Math.Min(255,Math.Round(opacity/8)*8);
        }
        if(pacer.Ready(now)){
            double start=clock.Elapsed.TotalMilliseconds;
            if(overlay.Render(sprites,frames))pacer.Record(now,clock.Elapsed.TotalMilliseconds-start);
        }
        previous=cursor;lastInput=now;moving=moved;
    }
    void Clear(){sprites.Clear();pool.Clear();overlay.Release();}
    public void Dispose(){timer.Dispose();Clear();overlay.Dispose();foreach(var f in frames)f.Dispose();frames.Clear();if(atlas!=null)atlas.Dispose();}
}

// Keep input/emission time independent of the compositor's sustainable frame rate.
sealed class TrailFramePacer
{
    static readonly int[] rates={60,45,30,24,20,15};
    int level;double next,lastTick=-1,tickMs,costMs,overload=-1,spare=-1;
    public int FrameRate { get { return rates[level]; } }
    public void Reset(){level=0;next=0;lastTick=-1;tickMs=costMs=0;overload=spare=-1;}
    public bool Ready(double now){
        if(lastTick>=0){double gap=now-lastTick;
            if(gap>0&&gap<250)tickMs=tickMs==0?gap:tickMs+(gap-tickMs)*.1;
            else if(gap>=250){tickMs=0;overload=spare=-1;next=now;}
        }
        lastTick=now;
        if(now+.01<next)return false;
        double period=1000.0/FrameRate;
        next=next==0||now-next>period*2?now+period:next+period;
        return true;
    }
    public void Record(double now,double milliseconds){
        costMs=costMs==0?milliseconds:costMs+(milliseconds-costMs)*.15;
        double period=1000.0/FrameRate;
        bool busy=costMs>period*.75||tickMs>period*1.2;
        if(busy){
            spare=-1;if(overload<0)overload=now;
            if(now-overload<500||level==rates.Length-1)return;
            do{level++;period=1000.0/FrameRate;}
            while(level<rates.Length-1&&(costMs>period*.7||tickMs>period*1.1));
        }else{
            overload=-1;
            if(level==0||costMs>500.0/rates[level-1]||tickMs>1100.0/rates[level-1]){spare=-1;return;}
            if(spare<0)spare=now;
            if(now-spare<3000)return;
            level--;
        }
        next=now+1000.0/FrameRate;overload=spare=-1;
    }
}

sealed class TrailFrame : IDisposable
{
    public readonly int Width,Height;public readonly IntPtr DC;readonly IntPtr bitmap,old;
    public TrailFrame(Bitmap atlas,Rectangle source,int edge){
        double scale=edge/(double)Math.Max(source.Width,source.Height);Width=Math.Max(1,(int)Math.Round(source.Width*scale));Height=Math.Max(1,(int)Math.Round(source.Height*scale));
        using(var image=new Bitmap(Width,Height,PixelFormat.Format32bppPArgb)){
            using(var g=Graphics.FromImage(image)){g.InterpolationMode=InterpolationMode.HighQualityBicubic;g.DrawImage(atlas,new Rectangle(0,0,Width,Height),source,GraphicsUnit.Pixel);}
            DC=CreateCompatibleDC(IntPtr.Zero);bitmap=image.GetHbitmap(Color.FromArgb(0));old=SelectObject(DC,bitmap);
        }
    }
    public void Dispose(){SelectObject(DC,old);DeleteObject(bitmap);DeleteDC(DC);}
    [DllImport("gdi32.dll")]static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")]static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
    [DllImport("gdi32.dll")]static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")]static extern bool DeleteDC(IntPtr dc);
}

sealed class TrailSprite
{
    public double Born,X,Y,Vx,Vy;public int Frame;public byte Alpha;
    public void Glide(double dt){double decay=Math.Exp(-8*Math.Max(0,dt)/1000),travel=(1-decay)/8;X+=Vx*travel;Y+=Vy*travel;Vx*=decay;Vy*=decay;}
}

// One premultiplied DIB for the local trail bounds; cached sprites, one compositor update.
sealed class TrailOverlay : Form
{
    IntPtr dc,bitmap,old,bits;Bitmap surface;Graphics graphics;int capacityW,capacityH,lastHash;
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams { get { var p=base.CreateParams;p.ExStyle|=0x80000|0x20|0x80|0x8000000;return p; } }
    public TrailOverlay(){FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;TopMost=true;StartPosition=FormStartPosition.Manual;}
    protected override void WndProc(ref Message m){if(m.Msg==0x84){m.Result=new IntPtr(-1);return;}if(m.Msg==0x21){m.Result=new IntPtr(3);return;}base.WndProc(ref m);}
    public bool Render(List<TrailSprite> sprites,List<TrailFrame> frames){
        Rectangle bounds=Rectangle.Empty;int hash=17;
        unchecked{foreach(var s in sprites){if(s.Alpha==0)continue;var f=frames[s.Frame];var rect=new Rectangle((int)Math.Round(s.X-f.Width/2.0),(int)Math.Round(s.Y-f.Height/2.0),f.Width,f.Height);bounds=bounds.IsEmpty?rect:Rectangle.Union(bounds,rect);hash=hash*31+rect.X;hash=hash*31+rect.Y;hash=hash*31+s.Frame;hash=hash*31+s.Alpha;}}
        bounds=Rectangle.Intersect(bounds,SystemInformation.VirtualScreen);
        if(bounds.IsEmpty){if(Visible)Hide();lastHash=0;return false;}
        unchecked{hash=hash*31+bounds.GetHashCode();}
        if(Visible&&hash==lastHash)return false;lastHash=hash;
        if(surface==null||bounds.Width>capacityW||bounds.Height>capacityH){
            int w=Math.Max(capacityW,(bounds.Width+127)/128*128),h=Math.Max(capacityH,(bounds.Height+127)/128*128);Release();capacityW=w;capacityH=h;
            dc=CreateCompatibleDC(IntPtr.Zero);var info=new BITMAPINFO {size=40,width=w,height=-h,planes=1,bitCount=32};bitmap=CreateDIBSection(dc,ref info,0,out bits,IntPtr.Zero,0);if(bitmap==IntPtr.Zero)throw new System.ComponentModel.Win32Exception();old=SelectObject(dc,bitmap);
            surface=new Bitmap(w,h,w*4,PixelFormat.Format32bppPArgb,bits);graphics=Graphics.FromImage(surface);graphics.CompositingMode=CompositingMode.SourceOver;graphics.PixelOffsetMode=PixelOffsetMode.Half;
        }
        graphics.CompositingMode=CompositingMode.SourceCopy;
        graphics.FillRectangle(Brushes.Transparent,0,0,bounds.Width,bounds.Height);
        graphics.CompositingMode=CompositingMode.SourceOver;graphics.Flush(FlushIntention.Sync);
        foreach(var s in sprites){if(s.Alpha==0)continue;var f=frames[s.Frame];int x=(int)Math.Round(s.X-f.Width/2.0)-bounds.X,y=(int)Math.Round(s.Y-f.Height/2.0)-bounds.Y;AlphaBlend(dc,x,y,f.Width,f.Height,f.DC,0,0,f.Width,f.Height,new BLEND{alpha=s.Alpha,format=1});}
        GdiFlush();
        var size=new SIZE{cx=bounds.Width,cy=bounds.Height};var dst=new POINT{x=bounds.X,y=bounds.Y};var origin=new POINT();var blend=new BLEND{alpha=255,format=1};
        UpdateLayeredWindow(Handle,IntPtr.Zero,ref dst,ref size,dc,ref origin,0,ref blend,2);if(!Visible)Show();
        return true;
    }
    public void Release(){if(Visible)Hide();if(graphics!=null){graphics.Dispose();graphics=null;}if(surface!=null){surface.Dispose();surface=null;}if(dc!=IntPtr.Zero){SelectObject(dc,old);DeleteObject(bitmap);DeleteDC(dc);dc=IntPtr.Zero;}capacityW=capacityH=lastHash=0;}
    protected override void Dispose(bool disposing){if(disposing)Release();base.Dispose(disposing);}
    [StructLayout(LayoutKind.Sequential)]struct POINT{public int x,y;}
    [StructLayout(LayoutKind.Sequential)]struct SIZE{public int cx,cy;}
    [StructLayout(LayoutKind.Sequential,Pack=1)]struct BLEND{public byte op,flags,alpha,format;}
    [StructLayout(LayoutKind.Sequential)]struct BITMAPINFO{public uint size;public int width,height;public ushort planes,bitCount;public uint compression,sizeImage;public int xPels,yPels;public uint clrUsed,clrImportant;}
    [DllImport("user32.dll")]static extern bool UpdateLayeredWindow(IntPtr hwnd,IntPtr dst,ref POINT pos,ref SIZE size,IntPtr src,ref POINT origin,int key,ref BLEND blend,int flags);
    [DllImport("gdi32.dll")]static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")]static extern IntPtr CreateDIBSection(IntPtr dc,ref BITMAPINFO info,uint usage,out IntPtr bits,IntPtr section,uint offset);
    [DllImport("gdi32.dll")]static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
    [DllImport("gdi32.dll")]static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")]static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")]static extern bool GdiFlush();
    [DllImport("msimg32.dll")]static extern bool AlphaBlend(IntPtr dst,int x,int y,int width,int height,IntPtr src,int sx,int sy,int sw,int sh,BLEND blend);
}
