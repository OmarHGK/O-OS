using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Windows.Foundation;

namespace OosBridge
{
    internal static class WinRtAwait
    {
        public static T Wait<T>(IAsyncOperation<T> op, int timeoutMs)
        {
            if (op == null) throw new ArgumentNullException("op");
            if (op.Status == AsyncStatus.Completed) return op.GetResults();

            using (var mre = new ManualResetEventSlim(false))
            {
                op.Completed = delegate(IAsyncOperation<T> asyncInfo, AsyncStatus asyncStatus)
                {
                    try { mre.Set(); } catch { }
                };
                if (op.Status == AsyncStatus.Started)
                {
                    if (!mre.Wait(timeoutMs))
                    {
                        try { op.Cancel(); } catch { }
                        throw new TimeoutException("WinRT async operation timed out");
                    }
                }
                if (op.Status == AsyncStatus.Completed)
                {
                    return op.GetResults();
                }
                Exception err = op.ErrorCode;
                if (err != null) throw err;
                throw new InvalidOperationException("WinRT operation ended with status: " + op.Status);
            }
        }
    }

    internal static class BridgeUtil
    {
        private static readonly DateTime UnixEpoch = new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc);

        public static long NowMs()
        {
            return (long)(DateTime.UtcNow - UnixEpoch).TotalMilliseconds;
        }

        public static long ToUnixMs(DateTime dt)
        {
            return (long)(dt.ToUniversalTime() - UnixEpoch).TotalMilliseconds;
        }

        public static string FormatHwnd(IntPtr hwnd)
        {
            return "0x" + hwnd.ToInt64().ToString("X8", CultureInfo.InvariantCulture);
        }

        public static IntPtr ParseHwnd(object raw)
        {
            if (raw == null) return IntPtr.Zero;
            if (raw is int) return new IntPtr((int)raw);
            if (raw is long) return new IntPtr((long)raw);
            string s = raw.ToString().Trim();
            if (string.IsNullOrEmpty(s)) return IntPtr.Zero;

            long val;
            if (s.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
            {
                if (long.TryParse(s.Substring(2), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out val))
                    return new IntPtr(val);
            }
            if (long.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out val))
                return new IntPtr(val);
            if (long.TryParse(s, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out val))
                return new IntPtr(val);

            return IntPtr.Zero;
        }

        public static Dictionary<string, object> MakeRect(int x, int y, int w, int h)
        {
            return new Dictionary<string, object>
            {
                { "x", x },
                { "y", y },
                { "w", w },
                { "h", h }
            };
        }

        public static string GetString(Dictionary<string, object> d, string key, string fallback)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            return d[key].ToString();
        }

        public static bool GetBool(Dictionary<string, object> d, string key, bool fallback)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            object v = d[key];
            if (v is bool) return (bool)v;
            bool parsed;
            if (bool.TryParse(v.ToString(), out parsed)) return parsed;
            return fallback;
        }

        public static int GetInt(Dictionary<string, object> d, string key, int fallback)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            object v = d[key];
            if (v is int) return (int)v;
            if (v is long) return (int)(long)v;
            if (v is double) return (int)(double)v;
            if (v is decimal) return (int)(decimal)v;
            int parsed;
            if (int.TryParse(v.ToString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed)) return parsed;
            double dParsed;
            if (double.TryParse(v.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out dParsed)) return (int)dParsed;
            return fallback;
        }

        public static double GetDouble(Dictionary<string, object> d, string key, double fallback)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            object v = d[key];
            if (v is double) return (double)v;
            if (v is float) return (double)(float)v;
            if (v is int) return (double)(int)v;
            if (v is long) return (double)(long)v;
            if (v is decimal) return (double)(decimal)v;
            double parsed;
            if (double.TryParse(v.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out parsed)) return parsed;
            return fallback;
        }

        public static Dictionary<string, object> GetDict(Dictionary<string, object> d, string key)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return null;
            return d[key] as Dictionary<string, object>;
        }

        public static List<string> GetStringList(Dictionary<string, object> d, string key)
        {
            var result = new List<string>();
            if (d == null || !d.ContainsKey(key) || d[key] == null) return result;
            var arr = d[key] as IEnumerable;
            if (arr == null || d[key] is string) return result;
            foreach (object item in arr)
            {
                if (item != null) result.Add(item.ToString());
            }
            return result;
        }

        public static string GetAppDataSubdir(string subName)
        {
            string baseDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "O-OS",
                subName);
            try
            {
                if (!Directory.Exists(baseDir)) Directory.CreateDirectory(baseDir);
            }
            catch
            {
            }
            return baseDir;
        }
    }

    internal sealed class BridgeIo
    {
        private readonly object _writeLock = new object();
        private readonly JavaScriptSerializer _writeSerializer;

        public BridgeIo()
        {
            Console.InputEncoding = new UTF8Encoding(false);
            Console.OutputEncoding = new UTF8Encoding(false);
            _writeSerializer = new JavaScriptSerializer();
            _writeSerializer.MaxJsonLength = int.MaxValue;
        }

        public Dictionary<string, object> ParseLine(string line)
        {
            if (string.IsNullOrWhiteSpace(line)) return null;
            var ser = new JavaScriptSerializer();
            ser.MaxJsonLength = int.MaxValue;
            return ser.DeserializeObject(line) as Dictionary<string, object>;
        }

        public void SendResponse(long id, object result)
        {
            var payload = new Dictionary<string, object>
            {
                { "id", id },
                { "ok", true },
                { "result", result }
            };
            WriteJson(payload);
        }

        public void SendError(long id, string error, string code)
        {
            var payload = new Dictionary<string, object>
            {
                { "id", id },
                { "ok", false },
                { "error", error ?? "Unknown error" }
            };
            if (!string.IsNullOrEmpty(code))
            {
                payload["code"] = code;
            }
            WriteJson(payload);
        }

        public void SendEvent(string eventName, object data)
        {
            var payload = new Dictionary<string, object>
            {
                { "event", eventName },
                { "data", data }
            };
            WriteJson(payload);
        }

        private void WriteJson(Dictionary<string, object> payload)
        {
            lock (_writeLock)
            {
                try
                {
                    string json = _writeSerializer.Serialize(payload);
                    Console.Out.WriteLine(json);
                    Console.Out.Flush();
                }
                catch
                {
                }
            }
        }
    }
}
