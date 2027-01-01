using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace OosBridge
{
    internal sealed class AudioMixer : IDisposable
    {
        private const int eRender = 0;
        private const int eMultimedia = 1;
        private const uint CLSCTX_ALL = 0x17;
        private const int STGM_READ = 0;
        private const ushort VT_LPWSTR = 31;

        private static readonly Guid IID_IAudioEndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
        private static readonly Guid IID_IAudioSessionManager2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        private static readonly Guid PKEY_Device_FriendlyName_Fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0");

        [StructLayout(LayoutKind.Sequential)]
        private struct PROPERTYKEY
        {
            public Guid fmtid;
            public uint pid;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PROPVARIANT
        {
            public ushort vt;
            public ushort wReserved1;
            public ushort wReserved2;
            public ushort wReserved3;
            public IntPtr p;
            public IntPtr p2;
        }

        [DllImport("ole32.dll")]
        private static extern int PropVariantClear(ref PROPVARIANT pvar);

        [ComImport]
        [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        private class MMDeviceEnumeratorComObject
        {
        }

        [ComImport]
        [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDeviceEnumerator
        {
            [PreserveSig]
            int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
            [PreserveSig]
            int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
            [PreserveSig]
            int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);
            [PreserveSig]
            int RegisterEndpointNotificationCallback(IntPtr pClient);
            [PreserveSig]
            int UnregisterEndpointNotificationCallback(IntPtr pClient);
        }

        [ComImport]
        [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDevice
        {
            [PreserveSig]
            int Activate(ref Guid iid, uint dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
            [PreserveSig]
            int OpenPropertyStore(int stgmAccess, out IPropertyStore ppProperties);
            [PreserveSig]
            int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
            [PreserveSig]
            int GetState(out int pdwState);
        }

        [ComImport]
        [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IPropertyStore
        {
            [PreserveSig]
            int GetCount(out uint cProps);
            [PreserveSig]
            int GetAt(uint iProp, out PROPERTYKEY pkey);
            [PreserveSig]
            int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
            [PreserveSig]
            int SetValue(ref PROPERTYKEY key, ref PROPVARIANT propvar);
            [PreserveSig]
            int Commit();
        }

        [ComImport]
        [Guid("657804FA-D6AD-4496-8A60-352752AF4F89")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioEndpointVolumeCallback
        {
            [PreserveSig]
            int OnNotify(IntPtr pNotifyData);
        }

        [ComImport]
        [Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioEndpointVolume
        {
            [PreserveSig]
            int RegisterControlChangeNotify(IAudioEndpointVolumeCallback pNotify);
            [PreserveSig]
            int UnregisterControlChangeNotify(IAudioEndpointVolumeCallback pNotify);
            [PreserveSig]
            int GetChannelCount(out uint pnChannelCount);
            [PreserveSig]
            int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
            [PreserveSig]
            int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
            [PreserveSig]
            int GetMasterVolumeLevel(out float pfLevelDB);
            [PreserveSig]
            int GetMasterVolumeLevelScalar(out float pfLevel);
            [PreserveSig]
            int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
            [PreserveSig]
            int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
            [PreserveSig]
            int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
            [PreserveSig]
            int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
            [PreserveSig]
            int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
            [PreserveSig]
            int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
            [PreserveSig]
            int GetVolumeStepInfo(out uint pnStep, out uint pnStepCount);
            [PreserveSig]
            int VolumeStepUp(ref Guid pguidEventContext);
            [PreserveSig]
            int VolumeStepDown(ref Guid pguidEventContext);
            [PreserveSig]
            int QueryHardwareSupport(out uint pdwHardwareSupportMask);
            [PreserveSig]
            int GetVolumeRange(out float pfLevelMinDB, out float pfLevelMaxDB, out float pfVolumeIncrementDB);
        }

        [ComImport]
        [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioSessionManager2
        {
            [PreserveSig]
            int GetAudioSessionControl(IntPtr audioSessionGuid, uint streamFlags, out IntPtr sessionControl);
            [PreserveSig]
            int GetSimpleAudioVolume(IntPtr audioSessionGuid, uint streamFlags, out IntPtr audioVolume);
            [PreserveSig]
            int GetSessionEnumerator(out IAudioSessionEnumerator sessionEnum);
            [PreserveSig]
            int RegisterSessionNotification(IntPtr sessionNotification);
            [PreserveSig]
            int UnregisterSessionNotification(IntPtr sessionNotification);
            [PreserveSig]
            int RegisterDuckNotification([MarshalAs(UnmanagedType.LPWStr)] string sessionID, IntPtr duckNotification);
            [PreserveSig]
            int UnregisterDuckNotification(IntPtr duckNotification);
        }

        [ComImport]
        [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioSessionEnumerator
        {
            [PreserveSig]
            int GetCount(out int sessionCount);
            [PreserveSig]
            int GetSession(int sessionCount, out IAudioSessionControl session);
        }

        [ComImport]
        [Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioSessionControl
        {
            [PreserveSig]
            int GetState(out int pRetVal);
            [PreserveSig]
            int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
            [PreserveSig]
            int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);
            [PreserveSig]
            int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
            [PreserveSig]
            int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);
            [PreserveSig]
            int GetGroupingParam(out Guid pRetVal);
            [PreserveSig]
            int SetGroupingParam(ref Guid overrideVal, ref Guid eventContext);
            [PreserveSig]
            int RegisterAudioSessionNotification(IntPtr newNotifications);
            [PreserveSig]
            int UnregisterAudioSessionNotification(IntPtr newNotifications);
        }

        [ComImport]
        [Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioSessionControl2
        {
            [PreserveSig]
            int GetState(out int pRetVal);
            [PreserveSig]
            int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
            [PreserveSig]
            int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);
            [PreserveSig]
            int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
            [PreserveSig]
            int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string value, ref Guid eventContext);
            [PreserveSig]
            int GetGroupingParam(out Guid pRetVal);
            [PreserveSig]
            int SetGroupingParam(ref Guid overrideVal, ref Guid eventContext);
            [PreserveSig]
            int RegisterAudioSessionNotification(IntPtr newNotifications);
            [PreserveSig]
            int UnregisterAudioSessionNotification(IntPtr newNotifications);
            [PreserveSig]
            int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
            [PreserveSig]
            int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
            [PreserveSig]
            int GetProcessId(out uint pRetVal);
            [PreserveSig]
            int IsSystemSoundsSession();
            [PreserveSig]
            int SetDuckingPreference([MarshalAs(UnmanagedType.Bool)] bool optOut);
        }

        [ComImport]
        [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface ISimpleAudioVolume
        {
            [PreserveSig]
            int SetMasterVolume(float fLevel, ref Guid eventContext);
            [PreserveSig]
            int GetMasterVolume(out float pfLevel);
            [PreserveSig]
            int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid eventContext);
            [PreserveSig]
            int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
        }

        [ComImport]
        [Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioMeterInformation
        {
            [PreserveSig]
            int GetPeakValue(out float pfPeak);
            [PreserveSig]
            int GetMeteringChannelCount(out uint pnChannelCount);
            [PreserveSig]
            int GetChannelsPeakValues(uint u32ChannelCount, IntPtr afPeakValues);
            [PreserveSig]
            int QueryHardwareSupport(out uint pdwHardwareSupportMask);
        }

        private sealed class EndpointVolumeCallbackImpl : IAudioEndpointVolumeCallback
        {
            private readonly AudioMixer _owner;
            public EndpointVolumeCallbackImpl(AudioMixer owner)
            {
                _owner = owner;
            }

            public int OnNotify(IntPtr pNotifyData)
            {
                _owner.OnVolumeNotification();
                return 0;
            }
        }

        private readonly BridgeIo _io;
        private readonly OcrAndCapture _capture;
        private readonly object _comLock = new object();

        private IMMDeviceEnumerator _enumerator;
        private IMMDevice _defaultDevice;
        private IAudioEndpointVolume _endpointVolume;
        private EndpointVolumeCallbackImpl _volumeCallback;
        private long _lastNotifyMs;
        private volatile bool _disposed;

        public AudioMixer(BridgeIo io, OcrAndCapture capture)
        {
            _io = io;
            _capture = capture;
        }

        public void Start()
        {
            lock (_comLock)
            {
                EnsureInitializedLocked();
            }
        }

        private void EnsureInitializedLocked()
        {
            if (_endpointVolume != null) return;

            try
            {
                _enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
                int hr = _enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia, out _defaultDevice);
                if (hr != 0 || _defaultDevice == null) return;

                Guid iid = IID_IAudioEndpointVolume;
                object obj;
                hr = _defaultDevice.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out obj);
                if (hr == 0 && obj != null)
                {
                    _endpointVolume = (IAudioEndpointVolume)obj;
                    _volumeCallback = new EndpointVolumeCallbackImpl(this);
                    _endpointVolume.RegisterControlChangeNotify(_volumeCallback);
                }
            }
            catch
            {
            }
        }

        private void OnVolumeNotification()
        {
            if (_disposed) return;
            long now = BridgeUtil.NowMs();
            if (now - Interlocked.Read(ref _lastNotifyMs) < 35) return;
            Interlocked.Exchange(ref _lastNotifyMs, now);

            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    var state = GetState();
                    _io.SendEvent("audio.volumeChanged", state);
                }
                catch { }
            });
        }

        public Dictionary<string, object> GetState()
        {
            float masterVol = 0.5f;
            bool masterMuted = false;
            string deviceName = "Default Output";
            var sessions = new List<Dictionary<string, object>>();

            lock (_comLock)
            {
                EnsureInitializedLocked();

                if (_endpointVolume != null)
                {
                    try
                    {
                        float v;
                        if (_endpointVolume.GetMasterVolumeLevelScalar(out v) == 0)
                            masterVol = Clamp01(v);
                        bool m;
                        if (_endpointVolume.GetMute(out m) == 0)
                            masterMuted = m;
                    }
                    catch { }
                }

                if (_defaultDevice != null)
                {
                    deviceName = GetDeviceFriendlyName(_defaultDevice) ?? deviceName;
                    sessions = EnumerateSessionsLocked(_defaultDevice);
                }
            }

            return new Dictionary<string, object>
            {
                { "masterVolume", Math.Round(masterVol, 3) },
                { "masterMuted", masterMuted },
                { "deviceName", deviceName },
                { "sessions", sessions }
            };
        }

        public void GetQuickMasterVolume(out double volume, out bool muted)
        {
            volume = 0.5;
            muted = false;
            lock (_comLock)
            {
                EnsureInitializedLocked();
                if (_endpointVolume != null)
                {
                    try
                    {
                        float v;
                        if (_endpointVolume.GetMasterVolumeLevelScalar(out v) == 0)
                            volume = Math.Round(Clamp01(v), 3);
                        bool m;
                        if (_endpointVolume.GetMute(out m) == 0)
                            muted = m;
                    }
                    catch { }
                }
            }
        }

        public double SetMasterVolume(double volume)
        {
            float clamped = Clamp01((float)volume);
            lock (_comLock)
            {
                EnsureInitializedLocked();
                if (_endpointVolume != null)
                {
                    Guid ctx = Guid.Empty;
                    _endpointVolume.SetMasterVolumeLevelScalar(clamped, ref ctx);
                }
            }
            EmitVolumeChangedAsync();
            return Math.Round(clamped, 3);
        }

        public bool SetMasterMute(bool muted)
        {
            lock (_comLock)
            {
                EnsureInitializedLocked();
                if (_endpointVolume != null)
                {
                    Guid ctx = Guid.Empty;
                    _endpointVolume.SetMute(muted, ref ctx);
                }
            }
            EmitVolumeChangedAsync();
            return muted;
        }

        public double SetAppVolume(int pid, double volume)
        {
            float clamped = Clamp01((float)volume);
            lock (_comLock)
            {
                EnsureInitializedLocked();
                if (_defaultDevice != null)
                {
                    ModifyAppSessionLocked(_defaultDevice, pid, true, clamped, false, false);
                }
            }
            EmitVolumeChangedAsync();
            return Math.Round(clamped, 3);
        }

        public bool SetAppMute(int pid, bool muted)
        {
            lock (_comLock)
            {
                EnsureInitializedLocked();
                if (_defaultDevice != null)
                {
                    ModifyAppSessionLocked(_defaultDevice, pid, false, 0f, true, muted);
                }
            }
            EmitVolumeChangedAsync();
            return muted;
        }

        private void EmitVolumeChangedAsync()
        {
            if (_disposed) return;
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    _io.SendEvent("audio.volumeChanged", GetState());
                }
                catch { }
            });
        }

        private List<Dictionary<string, object>> EnumerateSessionsLocked(IMMDevice device)
        {
            var result = new List<Dictionary<string, object>>();
            var seenPids = new Dictionary<int, Dictionary<string, object>>();

            IAudioSessionManager2 mgr = null;
            IAudioSessionEnumerator enumerator = null;
            try
            {
                Guid iid = IID_IAudioSessionManager2;
                object obj;
                if (device.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out obj) != 0 || obj == null)
                    return result;

                mgr = (IAudioSessionManager2)obj;
                if (mgr.GetSessionEnumerator(out enumerator) != 0 || enumerator == null)
                    return result;

                int count;
                if (enumerator.GetCount(out count) != 0) return result;

                for (int i = 0; i < count; i++)
                {
                    IAudioSessionControl ctrl = null;
                    try
                    {
                        if (enumerator.GetSession(i, out ctrl) != 0 || ctrl == null)
                            continue;

                        int state;
                        if (ctrl.GetState(out state) == 0 && state == 2) // AudioSessionStateExpired
                            continue;

                        var ctrl2 = ctrl as IAudioSessionControl2;
                        var simpleVol = ctrl as ISimpleAudioVolume;
                        if (ctrl2 == null || simpleVol == null) continue;

                        uint upid;
                        if (ctrl2.GetProcessId(out upid) != 0) continue;
                        int pid = (int)upid;

                        bool isSys = ctrl2.IsSystemSoundsSession() == 0;
                        if (isSys && pid == 0) continue;

                        float vol;
                        bool muted;
                        if (simpleVol.GetMasterVolume(out vol) != 0) vol = 1.0f;
                        if (simpleVol.GetMute(out muted) != 0) muted = false;

                        float peak = 0f;
                        var meter = ctrl as IAudioMeterInformation;
                        if (meter != null)
                        {
                            try { meter.GetPeakValue(out peak); } catch { }
                        }

                        if (seenPids.ContainsKey(pid))
                        {
                            // Keep highest peak across multiple sessions of same process
                            double prevPeak = BridgeUtil.GetDouble(seenPids[pid], "peak", 0.0);
                            if (peak > prevPeak) seenPids[pid]["peak"] = Math.Round(peak, 3);
                            continue;
                        }

                        string displayName = null;
                        try { ctrl2.GetDisplayName(out displayName); } catch { }

                        string exePath = WindowManager.GetProcessExePath(upid);
                        string procName = string.Empty;
                        if (!string.IsNullOrEmpty(exePath))
                        {
                            procName = Path.GetFileName(exePath);
                        }
                        else
                        {
                            try
                            {
                                using (var p = Process.GetProcessById(pid))
                                {
                                    procName = p.ProcessName + ".exe";
                                }
                            }
                            catch
                            {
                                procName = isSys ? "System Sounds" : ("pid-" + pid);
                            }
                        }

                        if (string.IsNullOrWhiteSpace(displayName) || displayName.StartsWith("@"))
                        {
                            displayName = Path.GetFileNameWithoutExtension(procName);
                            if (string.IsNullOrEmpty(displayName)) displayName = procName;
                        }

                        var entry = new Dictionary<string, object>
                        {
                            { "pid", pid },
                            { "processName", procName },
                            { "displayName", displayName },
                            { "volume", Math.Round(Clamp01(vol), 3) },
                            { "muted", muted },
                            { "peak", Math.Round(Clamp01(peak), 3) }
                        };

                        if (!string.IsNullOrEmpty(exePath))
                        {
                            string cachedIcon = _capture.GetCachedIconPathIfExists(exePath, 256);
                            if (!string.IsNullOrEmpty(cachedIcon))
                            {
                                entry["iconPath"] = cachedIcon;
                            }
                        }

                        seenPids[pid] = entry;
                        result.Add(entry);
                    }
                    catch
                    {
                    }
                    finally
                    {
                        if (ctrl != null) Marshal.ReleaseComObject(ctrl);
                    }
                }
            }
            catch
            {
            }
            finally
            {
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
                if (mgr != null) Marshal.ReleaseComObject(mgr);
            }

            return result;
        }

        private void ModifyAppSessionLocked(IMMDevice device, int targetPid, bool setVol, float vol, bool setMute, bool muted)
        {
            IAudioSessionManager2 mgr = null;
            IAudioSessionEnumerator enumerator = null;
            try
            {
                Guid iid = IID_IAudioSessionManager2;
                object obj;
                if (device.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out obj) != 0 || obj == null) return;

                mgr = (IAudioSessionManager2)obj;
                if (mgr.GetSessionEnumerator(out enumerator) != 0 || enumerator == null) return;

                int count;
                if (enumerator.GetCount(out count) != 0) return;

                Guid ctx = Guid.Empty;
                for (int i = 0; i < count; i++)
                {
                    IAudioSessionControl ctrl = null;
                    try
                    {
                        if (enumerator.GetSession(i, out ctrl) != 0 || ctrl == null) continue;
                        var ctrl2 = ctrl as IAudioSessionControl2;
                        var simpleVol = ctrl as ISimpleAudioVolume;
                        if (ctrl2 == null || simpleVol == null) continue;

                        uint upid;
                        if (ctrl2.GetProcessId(out upid) != 0) continue;
                        if ((int)upid == targetPid)
                        {
                            if (setVol) simpleVol.SetMasterVolume(vol, ref ctx);
                            if (setMute) simpleVol.SetMute(muted, ref ctx);
                        }
                    }
                    catch { }
                    finally
                    {
                        if (ctrl != null) Marshal.ReleaseComObject(ctrl);
                    }
                }
            }
            catch
            {
            }
            finally
            {
                if (enumerator != null) Marshal.ReleaseComObject(enumerator);
                if (mgr != null) Marshal.ReleaseComObject(mgr);
            }
        }

        private static string GetDeviceFriendlyName(IMMDevice device)
        {
            IPropertyStore props = null;
            try
            {
                if (device.OpenPropertyStore(STGM_READ, out props) != 0 || props == null) return null;
                var key = new PROPERTYKEY { fmtid = PKEY_Device_FriendlyName_Fmtid, pid = 14 };
                PROPVARIANT pv;
                if (props.GetValue(ref key, out pv) == 0)
                {
                    try
                    {
                        if (pv.vt == VT_LPWSTR && pv.p != IntPtr.Zero)
                        {
                            return Marshal.PtrToStringUni(pv.p);
                        }
                    }
                    finally
                    {
                        PropVariantClear(ref pv);
                    }
                }
            }
            catch
            {
            }
            finally
            {
                if (props != null) Marshal.ReleaseComObject(props);
            }
            return null;
        }

        private static float Clamp01(float v)
        {
            if (float.IsNaN(v) || float.IsInfinity(v)) return 0f;
            if (v < 0f) return 0f;
            if (v > 1f) return 1f;
            return v;
        }

        public void Dispose()
        {
            _disposed = true;
            lock (_comLock)
            {
                if (_endpointVolume != null)
                {
                    try
                    {
                        if (_volumeCallback != null)
                            _endpointVolume.UnregisterControlChangeNotify(_volumeCallback);
                    }
                    catch { }
                    try { Marshal.ReleaseComObject(_endpointVolume); } catch { }
                    _endpointVolume = null;
                }
                if (_defaultDevice != null)
                {
                    try { Marshal.ReleaseComObject(_defaultDevice); } catch { }
                    _defaultDevice = null;
                }
                if (_enumerator != null)
                {
                    try { Marshal.ReleaseComObject(_enumerator); } catch { }
                    _enumerator = null;
                }
            }
        }
    }
}
