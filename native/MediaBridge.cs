using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Threading;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace OosBridge
{
    internal sealed class MediaBridge : IDisposable
    {
        private readonly BridgeIo _io;
        private readonly object _lock = new object();

        private GlobalSystemMediaTransportControlsSessionManager _manager;
        private GlobalSystemMediaTransportControlsSession _currentSession;
        private Dictionary<string, object> _lastState;
        private volatile bool _initialized;
        private volatile bool _disposed;

        public MediaBridge(BridgeIo io)
        {
            _io = io;
            _lastState = CreateEmptyState();
        }

        public void StartAsync()
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                InitializeInternal();
            });
        }

        private void InitializeInternal()
        {
            try
            {
                var mgr = WinRtAwait.Wait(GlobalSystemMediaTransportControlsSessionManager.RequestAsync(), 5000);
                if (mgr == null || _disposed) return;

                lock (_lock)
                {
                    _manager = mgr;
                    _manager.CurrentSessionChanged += OnCurrentSessionChanged;
                    _initialized = true;
                }

                AttachCurrentSession();
                RefreshAndEmit(false);
            }
            catch
            {
                // Gracefully degrade in headless/no-SMTC contexts
                _initialized = false;
            }
        }

        private void OnCurrentSessionChanged(GlobalSystemMediaTransportControlsSessionManager sender, CurrentSessionChangedEventArgs args)
        {
            if (_disposed) return;
            ThreadPool.QueueUserWorkItem(delegate
            {
                AttachCurrentSession();
                RefreshAndEmit(true);
            });
        }

        private void AttachCurrentSession()
        {
            lock (_lock)
            {
                if (_currentSession != null)
                {
                    try
                    {
                        _currentSession.MediaPropertiesChanged -= OnMediaPropertiesChanged;
                        _currentSession.PlaybackInfoChanged -= OnPlaybackInfoChanged;
                    }
                    catch { }
                    _currentSession = null;
                }

                if (_manager != null)
                {
                    try
                    {
                        _currentSession = _manager.GetCurrentSession();
                        if (_currentSession != null)
                        {
                            _currentSession.MediaPropertiesChanged += OnMediaPropertiesChanged;
                            _currentSession.PlaybackInfoChanged += OnPlaybackInfoChanged;
                        }
                    }
                    catch
                    {
                        _currentSession = null;
                    }
                }
            }
        }

        private void OnMediaPropertiesChanged(GlobalSystemMediaTransportControlsSession sender, MediaPropertiesChangedEventArgs args)
        {
            if (_disposed) return;
            ThreadPool.QueueUserWorkItem(delegate { RefreshAndEmit(true); });
        }

        private void OnPlaybackInfoChanged(GlobalSystemMediaTransportControlsSession sender, PlaybackInfoChangedEventArgs args)
        {
            if (_disposed) return;
            ThreadPool.QueueUserWorkItem(delegate { RefreshAndEmit(true); });
        }

        public Dictionary<string, object> GetState()
        {
            if (!_initialized)
            {
                InitializeInternal();
            }
            return RefreshAndEmit(false);
        }

        public bool PlayPause()
        {
            var session = GetSessionSafe();
            if (session == null) return false;
            try
            {
                bool ok = WinRtAwait.Wait(session.TryTogglePlayPauseAsync(), 3000);
                ThreadPool.QueueUserWorkItem(delegate
                {
                    Thread.Sleep(120);
                    RefreshAndEmit(true);
                });
                return ok;
            }
            catch
            {
                return false;
            }
        }

        public bool Next()
        {
            var session = GetSessionSafe();
            if (session == null) return false;
            try
            {
                bool ok = WinRtAwait.Wait(session.TrySkipNextAsync(), 3000);
                ThreadPool.QueueUserWorkItem(delegate
                {
                    Thread.Sleep(180);
                    RefreshAndEmit(true);
                });
                return ok;
            }
            catch
            {
                return false;
            }
        }

        public bool Prev()
        {
            var session = GetSessionSafe();
            if (session == null) return false;
            try
            {
                bool ok = WinRtAwait.Wait(session.TrySkipPreviousAsync(), 3000);
                ThreadPool.QueueUserWorkItem(delegate
                {
                    Thread.Sleep(180);
                    RefreshAndEmit(true);
                });
                return ok;
            }
            catch
            {
                return false;
            }
        }

        private GlobalSystemMediaTransportControlsSession GetSessionSafe()
        {
            lock (_lock)
            {
                if (_currentSession != null) return _currentSession;
                if (_manager != null)
                {
                    try { _currentSession = _manager.GetCurrentSession(); } catch { }
                    return _currentSession;
                }
                return null;
            }
        }

        private Dictionary<string, object> RefreshAndEmit(bool emitEvent)
        {
            Dictionary<string, object> state = ReadCurrentState();
            lock (_lock)
            {
                _lastState = state;
            }
            if (emitEvent && !_disposed)
            {
                _io.SendEvent("media.changed", state);
            }
            return state;
        }

        private Dictionary<string, object> ReadCurrentState()
        {
            var session = GetSessionSafe();
            if (session == null)
            {
                return CreateEmptyState();
            }

            try
            {
                var props = WinRtAwait.Wait(session.TryGetMediaPropertiesAsync(), 4000);
                var playback = session.GetPlaybackInfo();
                var timeline = session.GetTimelineProperties();

                string title = props != null && props.Title != null ? props.Title : string.Empty;
                string artist = props != null && props.Artist != null ? props.Artist : string.Empty;
                string album = props != null && props.AlbumTitle != null ? props.AlbumTitle : string.Empty;
                string sourceApp = session.SourceAppUserModelId ?? string.Empty;
                string statusStr = MapPlaybackStatus(playback != null ? playback.PlaybackStatus : GlobalSystemMediaTransportControlsSessionPlaybackStatus.Closed);

                string thumbDataUrl = null;
                Dictionary<string, object> dominantRgb = null;

                if (props != null && props.Thumbnail != null)
                {
                    ExtractThumbnailAndAura(props.Thumbnail, out thumbDataUrl, out dominantRgb);
                }

                bool available = !string.IsNullOrEmpty(title) || !string.IsNullOrEmpty(artist) || statusStr == "Playing" || statusStr == "Paused";

                var result = new Dictionary<string, object>
                {
                    { "available", available },
                    { "title", title },
                    { "artist", artist },
                    { "albumTitle", album },
                    { "sourceApp", sourceApp },
                    { "playbackStatus", statusStr },
                    { "thumbnailDataUrl", thumbDataUrl },
                    { "dominantRgb", dominantRgb },
                    { "updatedAt", BridgeUtil.NowMs() }
                };

                if (timeline != null)
                {
                    double dur = timeline.EndTime.TotalSeconds;
                    double pos = timeline.Position.TotalSeconds;
                    if (dur > 0)
                    {
                        result["durationSec"] = Math.Round(dur, 2);
                        result["positionSec"] = Math.Round(Math.Max(0, pos), 2);
                    }
                }

                return result;
            }
            catch
            {
                return CreateEmptyState();
            }
        }

        private static string MapPlaybackStatus(GlobalSystemMediaTransportControlsSessionPlaybackStatus status)
        {
            switch (status)
            {
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing: return "Playing";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Paused: return "Paused";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Stopped: return "Stopped";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Closed: return "Closed";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Changing: return "Changing";
                case GlobalSystemMediaTransportControlsSessionPlaybackStatus.Opened: return "Opened";
                default: return "Unknown";
            }
        }

        private static void ExtractThumbnailAndAura(
            IRandomAccessStreamReference thumbRef,
            out string dataUrl,
            out Dictionary<string, object> dominantRgb)
        {
            dataUrl = null;
            dominantRgb = null;
            try
            {
                using (var winrtStream = WinRtAwait.Wait(thumbRef.OpenReadAsync(), 4000))
                {
                    ulong streamSize = winrtStream.Size;
                    if (streamSize == 0 || streamSize > 16UL * 1024UL * 1024UL) return;

                    byte[] rawBytes;
                    using (var reader = new DataReader(winrtStream.GetInputStreamAt(0)))
                    {
                        uint loaded = WinRtAwait.Wait(reader.LoadAsync((uint)streamSize), 4000);
                        rawBytes = new byte[loaded];
                        reader.ReadBytes(rawBytes);
                    }

                    using (var mem = new MemoryStream(rawBytes))
                    using (var rawImg = Image.FromStream(mem))
                    {
                        int maxDim = 160;
                        int w = rawImg.Width;
                        int h = rawImg.Height;
                        if (w > maxDim || h > maxDim)
                        {
                            double scale = Math.Min((double)maxDim / w, (double)maxDim / h);
                            w = Math.Max(1, (int)Math.Round(w * scale));
                            h = Math.Max(1, (int)Math.Round(h * scale));
                        }

                        using (var scaled = new Bitmap(w, h, PixelFormat.Format24bppRgb))
                        {
                            using (var g = Graphics.FromImage(scaled))
                            {
                                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                                g.DrawImage(rawImg, 0, 0, w, h);
                            }

                            dominantRgb = ComputeDominantAuraRgb(scaled);

                            using (var outMs = new MemoryStream())
                            {
                                ImageCodecInfo jpgCodec = ImageCodecInfo.GetImageEncoders().FirstOrDefault(c => c.MimeType == "image/jpeg");
                                if (jpgCodec != null)
                                {
                                    using (var ep = new EncoderParameters(1))
                                    {
                                        ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 84L);
                                        scaled.Save(outMs, jpgCodec, ep);
                                    }
                                    dataUrl = "data:image/jpeg;base64," + Convert.ToBase64String(outMs.ToArray());
                                }
                                else
                                {
                                    scaled.Save(outMs, ImageFormat.Png);
                                    dataUrl = "data:image/png;base64," + Convert.ToBase64String(outMs.ToArray());
                                }
                            }
                        }
                    }
                }
            }
            catch
            {
                dataUrl = null;
                dominantRgb = null;
            }
        }

        private static Dictionary<string, object> ComputeDominantAuraRgb(Bitmap bmp)
        {
            double wR = 0, wG = 0, wB = 0, wSum = 0;
            double allR = 0, allG = 0, allB = 0;
            int allCount = 0;

            int stepX = Math.Max(1, bmp.Width / 24);
            int stepY = Math.Max(1, bmp.Height / 24);

            for (int y = 0; y < bmp.Height; y += stepY)
            {
                for (int x = 0; x < bmp.Width; x += stepX)
                {
                    Color c = bmp.GetPixel(x, y);
                    allR += c.R;
                    allG += c.G;
                    allB += c.B;
                    allCount++;

                    int max = Math.Max(c.R, Math.Max(c.G, c.B));
                    int min = Math.Min(c.R, Math.Min(c.G, c.B));
                    if (max < 28 || min > 235) continue;

                    double sat = max > 0 ? (double)(max - min) / max : 0.0;
                    double weight = 0.2 + sat * sat * 2.5;
                    wR += c.R * weight;
                    wG += c.G * weight;
                    wB += c.B * weight;
                    wSum += weight;
                }
            }

            int r, g, b;
            if (wSum > 0.01)
            {
                r = (int)Math.Round(wR / wSum);
                g = (int)Math.Round(wG / wSum);
                b = (int)Math.Round(wB / wSum);
            }
            else if (allCount > 0)
            {
                r = (int)Math.Round(allR / allCount);
                g = (int)Math.Round(allG / allCount);
                b = (int)Math.Round(allB / allCount);
            }
            else
            {
                r = 10; g = 132; b = 255;
            }

            return new Dictionary<string, object>
            {
                { "r", Math.Max(0, Math.Min(255, r)) },
                { "g", Math.Max(0, Math.Min(255, g)) },
                { "b", Math.Max(0, Math.Min(255, b)) }
            };
        }

        private static Dictionary<string, object> CreateEmptyState()
        {
            return new Dictionary<string, object>
            {
                { "available", false },
                { "title", string.Empty },
                { "artist", string.Empty },
                { "albumTitle", string.Empty },
                { "sourceApp", string.Empty },
                { "playbackStatus", "Closed" },
                { "thumbnailDataUrl", null },
                { "dominantRgb", null },
                { "updatedAt", BridgeUtil.NowMs() }
            };
        }

        public Dictionary<string, object> GetCachedStateSnapshot()
        {
            lock (_lock)
            {
                return _lastState ?? CreateEmptyState();
            }
        }

        public void Dispose()
        {
            _disposed = true;
            lock (_lock)
            {
                if (_currentSession != null)
                {
                    try
                    {
                        _currentSession.MediaPropertiesChanged -= OnMediaPropertiesChanged;
                        _currentSession.PlaybackInfoChanged -= OnPlaybackInfoChanged;
                    }
                    catch { }
                    _currentSession = null;
                }
                if (_manager != null)
                {
                    try { _manager.CurrentSessionChanged -= OnCurrentSessionChanged; } catch { }
                    _manager = null;
                }
            }
        }
    }
}
