using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

internal sealed class DesktopItem
{
    internal string Name, Path, Key;
    internal Rectangle Bounds;
    internal bool Folder, Bin;
    internal bool CanCarry { get { return Path != null && !Bin; } }
    internal bool CanRecycle { get { return CanCarry; } }
    internal bool Shortcut { get { return Path != null && String.Equals(System.IO.Path.GetExtension(Path), ".lnk", StringComparison.OrdinalIgnoreCase); } }
}

internal enum DesktopPlacement { Moved, AutoArrange, Blocked, Missing }

internal static class DesktopItems
{
    private const int DesktopWindow = 8, NeedDispatch = 1, AllViewItems = 2;
    private const uint PositionItem = 0x80;
    private static readonly Guid BrowserService = new Guid("4c96be40-915c-11cf-99d3-00aa004ae837");
    private static readonly Guid ShellBrowser = new Guid("000214e2-0000-0000-c000-000000000046");
    private static readonly Guid RecycleFolder = new Guid("645ff040-5081-101b-9f08-00aa002f954e");

    internal static IList<DesktopItem> Read(float scale)
    {
        var items = new List<DesktopItem>();
        Visit(scale, (item, view, list, child) => { items.Add(item); return false; });
        return items;
    }

    internal static DesktopPlacement Position(DesktopItem target, string identity, Point screenPosition, float scale)
    {
        var result = DesktopPlacement.Missing;
        Visit(scale, (item, view, list, child) =>
        {
            if (!item.CanCarry || item.Key != target.Key || item.Path != target.Path) return false;
            if (identity == null || Identity(item.Path) != identity) return true;
            int arrange = view.GetAutoArrange();
            if (arrange == 0) { result = DesktopPlacement.AutoArrange; return true; }
            result = DesktopPlacement.Blocked;
            if (arrange < 0 || !ScreenToClient(list, ref screenPosition)) return true;
            var children = new[] { child };
            var points = new[] { screenPosition };
            if (view.SelectAndPositionItems(1, children, points, PositionItem) == 0)
                result = DesktopPlacement.Moved;
            return true;
        });
        return result;
    }

    private static void Visit(float scale, Func<DesktopItem, IFolderView, IntPtr, IntPtr, bool> visit)
    {
        object windows = null, desktop = null, browser = null;
        IShellView shellView = null;
        IntPtr desktopPidl = IntPtr.Zero;
        try
        {
            windows = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("9ba05972-f6a8-11cf-a442-00a0c90a8f39")));
            object location = 0, root = null;
            int hwnd;
            desktop = ((dynamic)windows).FindWindowSW(ref location, ref root, DesktopWindow, out hwnd, NeedDispatch);
            var service = (IServiceProvider)desktop;
            Guid sid = BrowserService, iid = ShellBrowser;
            service.QueryService(ref sid, ref iid, out browser);
            ((IShellBrowser)browser).QueryActiveShellView(out shellView);
            var view = (IFolderView)shellView;
            IntPtr viewWindow;
            shellView.GetWindow(out viewWindow);
            IntPtr list = FindWindowEx(viewWindow, IntPtr.Zero, "SysListView32", null);
            if (list == IntPtr.Zero) list = viewWindow;
            if (!IsWindowVisible(list)) return;
            Marshal.ThrowExceptionForHR(SHGetSpecialFolderLocation(IntPtr.Zero, 0, out desktopPidl));
            int width = (int)(32 * scale);
            var view2 = shellView as IFolderView2;
            if (view2 != null)
            {
                int mode, size;
                if (view2.GetViewModeAndIconSize(out mode, out size) >= 0 && size > 0)
                    width = Math.Max(16, (int)(size * scale));
            }
            int count;
            view.ItemCount(AllViewItems, out count);
            for (int i = 0; i < count; i++)
            {
                IntPtr child = IntPtr.Zero;
                IShellItem item = null;
                try
                {
                    view.Item(i, out child);
                    Point position;
                    view.GetItemPosition(child, out position);
                    if (!ClientToScreen(list, ref position)) continue;
                    Guid shellItem = typeof(IShellItem).GUID;
                    Marshal.ThrowExceptionForHR(SHCreateItemWithParent(desktopPidl, null, child, ref shellItem, out item));
                    string name = Name(item, 0), source = Name(item, 0x80058000);
                    string parseName = Name(item, 0x80028000);
                    if (String.IsNullOrWhiteSpace(name)) continue;
                    var entry = new DesktopItem { Name = name, Path = source, Key = parseName ?? source ?? name, Bounds = new Rectangle(position.X, position.Y, width, width) };
                    entry.Bin = parseName != null && parseName.IndexOf(RecycleFolder.ToString(), StringComparison.OrdinalIgnoreCase) >= 0;
                    entry.Folder = source != null && Directory.Exists(source);
                    if (visit(entry, view, list, child)) return;
                }
                catch (COMException) { }
                finally
                {
                    Release(item);
                    if (child != IntPtr.Zero) Marshal.FreeCoTaskMem(child);
                }
            }
        }
        catch (Exception e)
        {
            Console.Error.WriteLine(e.Message);
        }
        finally
        {
            Release(shellView); Release(browser); Release(desktop); Release(windows);
            if (desktopPidl != IntPtr.Zero) Marshal.FreeCoTaskMem(desktopPidl);
        }
    }

    private static string Name(IShellItem item, uint type)
    {
        IntPtr value;
        if (item.GetDisplayName(type, out value) < 0) return null;
        try { return Marshal.PtrToStringUni(value); }
        finally { Marshal.FreeCoTaskMem(value); }
    }

    internal static void Release(object value)
    {
        if (value != null && Marshal.IsComObject(value)) Marshal.ReleaseComObject(value);
    }

    private static SafeFileHandle LockItem(string path)
    {
        return CreateFile(path, 0, 3, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero);
    }

    internal static string Identity(string path)
    {
        using (var handle = LockItem(path))
        {
            FileInformation info;
            return !handle.IsInvalid && GetFileInformationByHandle(handle, out info) && (info.Attributes & 0x400) == 0
                ? info.Volume + ":" + info.IndexHigh + ":" + info.IndexLow + ":" + info.CreationHigh + ":" + info.CreationLow : null;
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct FileInformation
    {
        public uint Attributes, CreationLow, CreationHigh, AccessLow, AccessHigh, WriteLow, WriteHigh,
            Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security, uint mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll")]
    private static extern bool GetFileInformationByHandle(SafeFileHandle handle, out FileInformation info);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")]
    private static extern bool ClientToScreen(IntPtr hwnd, ref Point point);
    [DllImport("user32.dll")]
    private static extern bool ScreenToClient(IntPtr hwnd, ref Point point);
    [DllImport("shell32.dll")]
    private static extern int SHCreateItemWithParent(IntPtr parent, [MarshalAs(UnmanagedType.Interface)] object folder, IntPtr child, ref Guid iid, out IShellItem item);
    [DllImport("shell32.dll")]
    private static extern int SHGetSpecialFolderLocation(IntPtr hwnd, int folder, out IntPtr item);

    [ComImport, Guid("6d5140c1-7436-11ce-8034-00aa006009fa"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IServiceProvider
    {
        void QueryService(ref Guid sid, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out object service);
    }
    [ComImport, Guid("000214e3-0000-0000-c000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellView
    {
        void GetWindow(out IntPtr hwnd);
    }
    [ComImport, Guid("000214e2-0000-0000-c000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellBrowser
    {
        void GetWindow(); void ContextSensitiveHelp(); void InsertMenusSB(); void SetMenuSB(); void RemoveMenusSB();
        void SetStatusTextSB(); void EnableModelessSB(); void TranslateAcceleratorSB(); void BrowseObject();
        void GetViewStateStream(); void GetControlWindow(); void SendControlMsg();
        void QueryActiveShellView(out IShellView view);
    }
    [ComImport, Guid("cde725b0-ccc9-4519-917e-325d72fab4ce"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFolderView
    {
        void GetCurrentViewMode(); void SetCurrentViewMode(); void GetFolder();
        void Item(int index, out IntPtr child);
        void ItemCount(uint flags, out int count);
        void Items(); void GetSelectionMarkedItem(); void GetFocusedItem();
        void GetItemPosition(IntPtr child, out Point point);
        void GetSpacing(); void GetDefaultSpacing();
        [PreserveSig] int GetAutoArrange();
        void SelectItem();
        [PreserveSig] int SelectAndPositionItems(uint count,
            [MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 0)] IntPtr[] children,
            [MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 0)] Point[] positions, uint flags);
    }
    [ComImport, Guid("1af3a467-214f-4298-908e-06b03e0b39f9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFolderView2
    {
        void GetCurrentViewMode(); void SetCurrentViewMode(); void GetFolder(); void Item(); void ItemCount(); void Items();
        void GetSelectionMarkedItem(); void GetFocusedItem(); void GetItemPosition(); void GetSpacing(); void GetDefaultSpacing();
        void GetAutoArrange(); void SelectItem(); void SelectAndPositionItems(); void SetGroupBy(); void GetGroupBy();
        void SetViewProperty(); void GetViewProperty(); void SetTileViewProperties(); void SetExtendedTileViewProperties();
        void SetText(); void SetCurrentFolderFlags(); void GetCurrentFolderFlags(); void GetSortColumnCount(); void SetSortColumns();
        void GetSortColumns(); void GetItem(); void GetVisibleItem(); void GetSelectedItem(); void GetSelection(); void GetSelectionState();
        void InvokeVerbOnSelection(); void SetViewModeAndIconSize();
        [PreserveSig] int GetViewModeAndIconSize(out int mode, out int size);
    }
}

[ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IShellItem
{
    [PreserveSig] int BindToHandler(IntPtr context, ref Guid handler, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out object result);
    [PreserveSig] int GetParent(out IShellItem parent);
    [PreserveSig] int GetDisplayName(uint kind, out IntPtr name);
}
