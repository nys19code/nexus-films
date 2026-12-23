// Partagé par l'installateur et l'outil qui le remplit : compression fournie par Windows (LZMS, avec contrôle d'intégrité).
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

static class Lzms
{
    const uint Algorithm = 5;
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool CreateCompressor(uint a, IntPtr alloc, out IntPtr h);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool SetCompressorInformation(IntPtr h, int kind, ref uint value, IntPtr size);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool Compress(IntPtr h, byte[] src, IntPtr n, byte[] dst, IntPtr cap, out IntPtr size);
    [DllImport("cabinet.dll")] static extern bool CloseCompressor(IntPtr h);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool CreateDecompressor(uint a, IntPtr alloc, out IntPtr h);
    [DllImport("cabinet.dll", SetLastError = true)] static extern bool Decompress(IntPtr h, byte[] src, IntPtr n, byte[] dst, IntPtr cap, out IntPtr size);
    [DllImport("cabinet.dll")] static extern bool CloseDecompressor(IntPtr h);

    public static byte[] Pack(byte[] raw)
    {
        IntPtr h, size;
        if (!CreateCompressor(Algorithm, IntPtr.Zero, out h)) throw new Win32Exception();
        try
        {
            uint block = (uint)Math.Max(1 << 20, raw.Length);
            SetCompressorInformation(h, 1, ref block, (IntPtr)4); // un seul bloc : meilleure compression
            var dst = new byte[raw.Length + (1 << 16)];
            if (!Compress(h, raw, (IntPtr)raw.Length, dst, (IntPtr)dst.Length, out size)) throw new Win32Exception();
            Array.Resize(ref dst, (int)size);
            return dst;
        }
        finally { CloseCompressor(h); }
    }

    public static byte[] Unpack(byte[] packed, int length)
    {
        IntPtr h, size;
        if (!CreateDecompressor(Algorithm, IntPtr.Zero, out h)) throw new Win32Exception();
        try
        {
            var dst = new byte[length];
            if (!Decompress(h, packed, (IntPtr)packed.Length, dst, (IntPtr)length, out size) || (int)size != length) throw new Exception("Le fichier d'installation est abîmé. Télécharge-le à nouveau.");
            return dst;
        }
        finally { CloseDecompressor(h); }
    }
}
