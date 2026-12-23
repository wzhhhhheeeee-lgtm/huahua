using System;
using System.IO;
using System.Runtime.InteropServices;

public static class Recycle
{
    private const uint Silent = 0x0004, NoErrorUi = 0x0400, WarnPermanent = 0x4000, EarlyFailure = 0x00100000,
        RecycleOnDelete = 0x00080000, AddUndoRecord = 0x20000000;

    internal static bool Send(string path, string identity)
    {
        if (identity == null) return false;
        IShellItem item = null;
        IFileOperation operation = null;
        IntPtr callback = IntPtr.Zero;
        try
        {
            path = Path.GetFullPath(path);
            if (!File.Exists(path) && !Directory.Exists(path)) return false;
            var drive = new DriveInfo(Path.GetPathRoot(path));
            if (drive.DriveType != DriveType.Fixed || DesktopItems.Identity(path) != identity) return false;
            Guid iid = typeof(IShellItem).GUID;
            Marshal.ThrowExceptionForHR(SHCreateItemFromParsingName(path, IntPtr.Zero, ref iid, out item));
            operation = (IFileOperation)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("3ad05575-8857-4850-9277-11b85bdb8e09")));
            var sink = new RecycleOnly(path, identity);
            operation.SetOperationFlags(Silent | NoErrorUi | WarnPermanent | EarlyFailure | RecycleOnDelete | AddUndoRecord);
            callback = Marshal.GetComInterfaceForObject(sink, typeof(IProgressSink));
            operation.DeleteItem(item, callback);
            operation.PerformOperations();
            bool aborted;
            operation.GetAnyOperationsAborted(out aborted);
            return !aborted && sink.Succeeded && !File.Exists(path) && !Directory.Exists(path);
        }
        catch (COMException) { return false; }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
        catch (ArgumentException) { return false; }
        finally
        {
            DesktopItems.Release(operation);
            if (callback != IntPtr.Zero) Marshal.Release(callback);
            DesktopItems.Release(item);
        }
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int SHCreateItemFromParsingName(string path, IntPtr context, ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out IShellItem item);

    [ComImport, Guid("947aab5f-0a5c-4c13-b4d6-4bf7836fc9f8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOperation
    {
        void Advise(); void Unadvise();
        void SetOperationFlags(uint flags);
        void SetProgressMessage(); void SetProgressDialog(); void SetProperties(); void SetOwnerWindow();
        void ApplyPropertiesToItem(); void ApplyPropertiesToItems(); void RenameItem(); void RenameItems();
        void MoveItem(); void MoveItems(); void CopyItem(); void CopyItems();
        void DeleteItem([MarshalAs(UnmanagedType.Interface)] IShellItem item, IntPtr sink);
        void DeleteItems(); void NewItem();
        void PerformOperations();
        void GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool aborted);
    }

    [ComVisible(true), Guid("04b0f1a7-9490-44bc-96e1-4296a31252e2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IProgressSink
    {
        [PreserveSig] int StartOperations();
        [PreserveSig] int FinishOperations(int result);
        [PreserveSig] int PreRenameItem(uint flags, IntPtr item, IntPtr name);
        [PreserveSig] int PostRenameItem(uint flags, IntPtr item, IntPtr name, int result, IntPtr created);
        [PreserveSig] int PreMoveItem(uint flags, IntPtr item, IntPtr destination, IntPtr name);
        [PreserveSig] int PostMoveItem(uint flags, IntPtr item, IntPtr destination, IntPtr name, int result, IntPtr created);
        [PreserveSig] int PreCopyItem(uint flags, IntPtr item, IntPtr destination, IntPtr name);
        [PreserveSig] int PostCopyItem(uint flags, IntPtr item, IntPtr destination, IntPtr name, int result, IntPtr created);
        [PreserveSig] int PreDeleteItem(uint flags, IShellItem item);
        [PreserveSig] int PostDeleteItem(uint flags, IntPtr item, int result, IntPtr created);
        [PreserveSig] int PreNewItem(uint flags, IntPtr destination, IntPtr name);
        [PreserveSig] int PostNewItem(uint flags, IntPtr destination, IntPtr name, IntPtr template, uint attributes, int result, IntPtr created);
        [PreserveSig] int UpdateProgress(uint total, uint current);
        [PreserveSig] int ResetTimer();
        [PreserveSig] int PauseTimer();
        [PreserveSig] int ResumeTimer();
    }

    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    public sealed class RecycleOnly : IProgressSink
    {
        private const int Abort = unchecked((int)0x80004004);
        private const uint WillRecycle = 0x80, FileSystemPath = 0x80058000;
        private readonly string path, identity;
        internal bool Succeeded { get; private set; }

        internal RecycleOnly(string path, string identity) { this.path = path; this.identity = identity; }

        public int PreDeleteItem(uint flags, IShellItem item)
        {
            IntPtr nativePath;
            if ((flags & WillRecycle) == 0 || item.GetDisplayName(FileSystemPath, out nativePath) < 0) return Abort;
            try
            {
                string actual = Marshal.PtrToStringUni(nativePath);
                bool sameItem = String.Equals(actual, path, StringComparison.OrdinalIgnoreCase) && DesktopItems.Identity(path) == identity;
                return sameItem ? 0 : Abort;
            }
            finally { Marshal.FreeCoTaskMem(nativePath); }
        }

        public int PostDeleteItem(uint flags, IntPtr item, int result, IntPtr created)
        { Succeeded = (flags & WillRecycle) != 0 && result >= 0; return 0; }

        public int StartOperations() { return 0; }
        public int FinishOperations(int result) { return 0; }
        public int PreRenameItem(uint flags, IntPtr item, IntPtr name) { return Abort; }
        public int PostRenameItem(uint flags, IntPtr item, IntPtr name, int result, IntPtr created) { return 0; }
        public int PreMoveItem(uint flags, IntPtr item, IntPtr destination, IntPtr name) { return Abort; }
        public int PostMoveItem(uint flags, IntPtr item, IntPtr destination, IntPtr name, int result, IntPtr created) { return 0; }
        public int PreCopyItem(uint flags, IntPtr item, IntPtr destination, IntPtr name) { return Abort; }
        public int PostCopyItem(uint flags, IntPtr item, IntPtr destination, IntPtr name, int result, IntPtr created) { return 0; }
        public int PreNewItem(uint flags, IntPtr destination, IntPtr name) { return Abort; }
        public int PostNewItem(uint flags, IntPtr destination, IntPtr name, IntPtr template, uint attributes, int result, IntPtr created) { return 0; }
        public int UpdateProgress(uint total, uint current) { return 0; }
        public int ResetTimer() { return 0; }
        public int PauseTimer() { return 0; }
        public int ResumeTimer() { return 0; }
    }
}
