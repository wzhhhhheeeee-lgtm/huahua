using System;
using System.ComponentModel;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

internal sealed class LayeredSurface : IDisposable
{
    internal const int WindowStyle = 0x80000; // WS_EX_LAYERED
    private readonly IntPtr dc, dib, previousBitmap;
    private readonly Bitmap pixels;
    private readonly Graphics graphics;
    private Region presentedShape;
    private IntPtr presentedWindow;
    internal Size Size { get { return pixels.Size; } }

    internal LayeredSurface(Size size)
    {
        dc = CreateCompatibleDC(IntPtr.Zero);
        if (dc == IntPtr.Zero) throw new Win32Exception();
        try
        {
            var header = new BitmapInfoHeader
            {
                Size = (uint)Marshal.SizeOf(typeof(BitmapInfoHeader)),
                Width = size.Width,
                Height = -size.Height,
                Planes = 1,
                BitCount = 32,
            };
            IntPtr bits;
            dib = CreateDIBSection(dc, ref header, 0, out bits, IntPtr.Zero, 0);
            if (dib == IntPtr.Zero) throw new Win32Exception();
            previousBitmap = SelectObject(dc, dib);
            if (previousBitmap == IntPtr.Zero || previousBitmap == new IntPtr(-1)) throw new Win32Exception();
            pixels = new Bitmap(size.Width, size.Height, size.Width * 4, PixelFormat.Format32bppPArgb, bits);
            graphics = Graphics.FromImage(pixels);
        }
        catch
        {
            Dispose();
            throw;
        }
    }

    internal void Present(IntPtr window, Point location, Region shape, Action<Graphics> paint)
    {
        graphics.Clear(Color.Transparent);
        var state = graphics.Save();
        try
        {
            graphics.SetClip(shape, CombineMode.Replace);
            paint(graphics);
        }
        finally { graphics.Restore(state); }
        graphics.Flush(FlushIntention.Sync);
        var source = Point.Empty;
        var size = pixels.Size;
        if (presentedShape == null || presentedWindow != window || !presentedShape.Equals(shape, graphics))
        {
            IntPtr boundary = shape.GetHrgn(graphics);
            if (boundary == IntPtr.Zero) throw new Win32Exception();
            if (SetWindowRgn(window, boundary, true) == 0)
            {
                int error = Marshal.GetLastWin32Error();
                DeleteObject(boundary);
                throw new Win32Exception(error);
            }
            // Windows owns the native region after SetWindowRgn succeeds.
            if (presentedShape != null) presentedShape.Dispose();
            presentedShape = shape.Clone();
            presentedWindow = window;
        }
        // AC_SRC_OVER with per-pixel alpha from the premultiplied BGRA surface.
        var blend = new BlendFunction { Opacity = 255, AlphaFormat = 1 };
        if (!UpdateLayeredWindow(window, IntPtr.Zero, ref location, ref size, dc, ref source, 0, ref blend, 2))
            throw new Win32Exception();
    }

    public void Dispose()
    {
        if (presentedShape != null) presentedShape.Dispose();
        if (graphics != null) graphics.Dispose();
        if (pixels != null) pixels.Dispose();
        if (previousBitmap != IntPtr.Zero && previousBitmap != new IntPtr(-1)) SelectObject(dc, previousBitmap);
        if (dib != IntPtr.Zero) DeleteObject(dib);
        if (dc != IntPtr.Zero) DeleteDC(dc);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapInfoHeader
    {
        internal uint Size;
        internal int Width, Height;
        internal ushort Planes, BitCount;
        internal uint Compression, ImageSize;
        internal int XPixelsPerMeter, YPixelsPerMeter;
        internal uint ColorsUsed, ImportantColors;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct BlendFunction { internal byte Operation, Flags, Opacity, AlphaFormat; }

    [DllImport("gdi32.dll", SetLastError = true)]
    private static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll", SetLastError = true)]
    private static extern IntPtr CreateDIBSection(IntPtr dc, ref BitmapInfoHeader info, uint usage, out IntPtr bits,
        IntPtr section, uint offset);
    [DllImport("gdi32.dll", SetLastError = true)]
    private static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] private static extern bool DeleteDC(IntPtr dc);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern int SetWindowRgn(IntPtr window, IntPtr region, bool redraw);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UpdateLayeredWindow(IntPtr window, IntPtr destination, ref Point position, ref Size size,
        IntPtr source, ref Point sourcePosition, uint colorKey, ref BlendFunction blend, uint flags);
}
