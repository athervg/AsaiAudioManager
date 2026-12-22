#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use rodio::{Decoder, OutputStreamBuilder, Sink, Source};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs::File,
    io::BufReader,
    path::Path,
    process::Command,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering::Relaxed},
        mpsc, Arc, Mutex,
    },
    time::{Duration, UNIX_EPOCH},
};
use tauri::{Manager, State};
use walkdir::WalkDir;

#[derive(Serialize, Deserialize)]
struct Entry {
    path: String,
    name: String,
    folder: String,
    stamp: String,
    seconds: f64,
}
#[derive(Serialize)]
struct Index {
    files: Vec<Entry>,
    skipped: usize,
}
type Library = Arc<Mutex<HashSet<String>>>;
fn decode(path: &str) -> Result<Decoder<BufReader<File>>, String> {
    let f = File::open(path).map_err(|e| e.to_string())?;
    Decoder::try_from(f).map_err(|e| e.to_string())
}
fn index(roots: Vec<String>, cache: Option<&Path>) -> Index {
    // Read only file headers on cache misses. Audio stays in the source folders.
    let previous: Vec<Entry> = cache
        .and_then(|path| std::fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let old: HashMap<_, _> = previous
        .into_iter()
        .map(|e| (e.path, (e.stamp, e.seconds)))
        .collect();
    let mut files = vec![];
    let mut skipped = 0;
    let mut seen = HashSet::new();
    for root in roots {
        for item in WalkDir::new(root).follow_root_links(false) {
            let Ok(item) = item else {
                skipped += 1;
                continue;
            };
            if !item.file_type().is_file() {
                continue;
            }
            let p = item.path();
            if !matches!(
                p.extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .as_str(),
                "wav" | "mp3" | "ogg" | "flac"
            ) {
                continue;
            }
            let Some(path) = p.to_str() else {
                skipped += 1;
                continue;
            };
            if !seen.insert(path.to_owned()) {
                continue;
            }
            let Ok(meta) = item.metadata() else {
                skipped += 1;
                continue;
            };
            let time = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |t| t.as_nanos());
            let stamp = format!("{}-{}", meta.len(), time);
            let seconds = old
                .get(path)
                .filter(|(id, _)| id == &stamp)
                .map(|(_, duration)| *duration)
                .unwrap_or_else(|| {
                    decode(path)
                        .ok()
                        .and_then(|d| d.total_duration())
                        .map_or(0., |d| d.as_secs_f64())
                });
            files.push(Entry {
                path: path.into(),
                name: item.file_name().to_string_lossy().into(),
                folder: p.parent().unwrap_or(Path::new("")).to_string_lossy().into(),
                seconds,
                stamp,
            });
        }
    }
    if let Some(path) = cache {
        if let Ok(json) = serde_json::to_vec(&files) {
            let _ = std::fs::write(path, json);
        }
    }
    Index { files, skipped }
}
#[tauri::command]
async fn scan(
    app: tauri::AppHandle,
    roots: Vec<String>,
    library: State<'_, Library>,
) -> Result<Index, String> {
    let cache = app.path().app_cache_dir().ok().and_then(|dir| {
        std::fs::create_dir_all(&dir).ok()?;
        Some(dir.join("index-v1.json"))
    });
    let data = tauri::async_runtime::spawn_blocking(move || index(roots, cache.as_deref()))
        .await
        .map_err(|e| e.to_string())?;
    *library.lock().unwrap() = data.files.iter().map(|e| e.path.clone()).collect();
    Ok(data)
}
fn check(path: &str, library: &Library) -> Result<(), String> {
    if library.lock().unwrap().contains(path) {
        Ok(())
    } else {
        Err("Sample no longer linked".into())
    }
}
// Collapse adjacent peaks as the input grows so long files use bounded memory.
fn analyze(path: &str) -> Result<(Vec<f32>, f64), String> {
    let decoder = decode(path)?;
    let rate = decoder.sample_rate() as f64 * decoder.channels() as f64;
    let mut bins = Vec::<f32>::new();
    let mut width = 1;
    let mut count = 0usize;
    for v in decoder {
        if count % width == 0 {
            bins.push(0.)
        }
        let b = bins.last_mut().unwrap();
        *b = b.max(v.abs());
        count += 1;
        if bins.len() == 4096 && count % width == 0 {
            for i in 0..2048 {
                bins[i] = bins[i * 2].max(bins[i * 2 + 1])
            }
            bins.truncate(2048);
            width *= 2;
        }
    }
    if count == 0 {
        return Err("Empty sample".into());
    }
    let mut peaks = vec![0f32; 128];
    for (i, b) in bins.iter().enumerate() {
        let j = i * 128 / bins.len();
        peaks[j] = peaks[j].max(*b)
    }
    Ok((peaks, count as f64 / rate))
}
#[tauri::command]
async fn waveform(path: String, library: State<'_, Library>) -> Result<(Vec<f32>, f64), String> {
    check(&path, &library)?;
    tauri::async_runtime::spawn_blocking(move || analyze(&path))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn reveal(path: String, library: State<'_, Library>) -> Result<(), String> {
    check(&path, &library)?;
    #[cfg(target_os = "macos")]
    let result = Command::new("open").args(["-R", &path]).spawn();
    #[cfg(target_os = "windows")]
    let result = Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{}\"", path))
        .spawn();
    #[cfg(target_os = "linux")]
    let result = Command::new("xdg-open")
        .arg(Path::new(&path).parent().unwrap())
        .spawn();
    result.map(|_| ()).map_err(|e| e.to_string())
}
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

// Rewind at the audio boundary. The webview only controls the switch and
// reads the source clock, so neither polling nor frame timing sets the loop length.
struct Audition<S> {
    input: S,
    looping: Arc<AtomicBool>,
    clock: Arc<AtomicU64>,
    samples: u64,
    per_second: u64,
}
impl<S: Source> Audition<S> {
    fn new(input: S, looping: Arc<AtomicBool>, start: f64) -> Self {
        let per_second = input.sample_rate() as u64 * input.channels() as u64;
        let samples = (start * per_second as f64).round() as u64;
        Self {
            input,
            looping,
            clock: Arc::new(AtomicU64::new(samples)),
            samples,
            per_second,
        }
    }
}
impl<S: Source> Iterator for Audition<S> {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        let sample = match self.input.next() {
            Some(sample) => sample,
            None if self.looping.load(Relaxed) => {
                self.try_seek(Duration::ZERO).ok()?;
                self.input.next()?
            }
            None => return None,
        };
        self.samples += 1;
        if self.samples % 128 == 0 {
            self.clock.store(self.samples, Relaxed)
        }
        Some(sample)
    }
}
impl<S: Source> Source for Audition<S> {
    fn channels(&self) -> u16 {
        self.input.channels()
    }
    fn sample_rate(&self) -> u32 {
        self.input.sample_rate()
    }
    fn current_span_len(&self) -> Option<usize> {
        self.input.current_span_len().filter(|n| *n > 0)
    }
    fn total_duration(&self) -> Option<Duration> {
        None
    }
    fn try_seek(&mut self, pos: Duration) -> Result<(), rodio::source::SeekError> {
        self.input.try_seek(pos)?;
        self.samples = (pos.as_secs_f64() * self.per_second as f64).round() as u64;
        self.clock.store(self.samples, Relaxed);
        Ok(())
    }
}

type Reply = Result<(bool, f64), String>;
struct Request {
    action: String,
    path: String,
    value: f64,
    volume: f32,
    pitch: i8,
    reply: mpsc::Sender<Reply>,
}
fn audio_thread(rx: mpsc::Receiver<Request>) {
    let mut stream = None;
    let mut current: Option<Sink> = None;
    // Keep seeks and status in original file seconds, regardless of audition rate.
    let mut rate = 1.0f64;
    let looping = Arc::new(AtomicBool::new(false));
    let mut clock = Arc::new(AtomicU64::new(0));
    let mut per_second = 1.;
    for r in rx {
        let result = (|| -> Reply {
            match r.action.as_str() {
                "loop" => looping.store(r.value > 0., Relaxed),
                "play" | "pitch" => {
                    let mut decoder = decode(&r.path)?;
                    let mut start = r.value;
                    let mut paused = false;
                    if r.action == "pitch" {
                        let Some(previous) = current.as_ref().filter(|s| !s.empty()) else {
                            return Ok((false, 0.));
                        };
                        start = clock.load(Relaxed) as f64 / per_second;
                        paused = previous.is_paused();
                    }
                    if start > 0. {
                        decoder
                            .try_seek(Duration::from_secs_f64(start))
                            .map_err(|e| e.to_string())?;
                    }
                    if stream.is_none() {
                        stream = Some(
                            OutputStreamBuilder::open_default_stream()
                                .map_err(|e| e.to_string())?,
                        )
                    }
                    let sink = Sink::connect_new(stream.as_ref().unwrap().mixer());
                    sink.set_volume(r.volume);
                    rate = 2.0f64.powf(f64::from(r.pitch) / 12.);
                    let source = Audition::new(decoder, looping.clone(), start);
                    clock = source.clock.clone();
                    per_second = source.per_second as f64;
                    if paused {
                        sink.pause()
                    }
                    sink.append(source.speed(rate as f32));
                    current = Some(sink);
                }
                "stop" => current = None,
                _ => {}
            }
            let Some(sink) = current.as_ref() else {
                return Ok((false, 0.));
            };
            match r.action.as_str() {
                "pause" => sink.pause(),
                "resume" => sink.play(),
                "volume" => sink.set_volume(r.volume),
                "seek" => {
                    sink.try_seek(Duration::from_secs_f64(r.value / rate))
                        .map_err(|e| e.to_string())?;
                }
                _ => {}
            }
            Ok((
                !sink.empty() && !sink.is_paused(),
                clock.load(Relaxed) as f64 / per_second,
            ))
        })();
        let _ = r.reply.send(result);
    }
}
#[tauri::command]
async fn audio(
    action: String,
    path: String,
    value: f64,
    volume: f32,
    pitch: i8,
    tx: State<'_, mpsc::Sender<Request>>,
    library: State<'_, Library>,
) -> Reply {
    if matches!(action.as_str(), "play" | "pitch") {
        check(&path, &library)?
    }
    let (reply, rx) = mpsc::channel();
    tx.send(Request {
        action,
        path,
        value: value.clamp(0., 86400.),
        volume: volume.clamp(0., 1.),
        pitch: pitch.clamp(-12, 12),
        reply,
    })
    .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?
}
// One logical radius for the webview, the macOS material and the Windows region.
#[tauri::command]
async fn window_radius(window: tauri::WebviewWindow) -> Result<f64, String> {
    let square = window.is_maximized().map_err(|e| e.to_string())?
        || window.is_fullscreen().map_err(|e| e.to_string())?;
    let radius = if square { 0.0 } else { 16.0 };
    #[cfg(windows)]
    {
        use windows_sys::Win32::Graphics::Gdi::{CreateRoundRectRgn, DeleteObject, SetWindowRgn};
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0;
        let size = window.outer_size().map_err(|e| e.to_string())?;
        let scale = window.scale_factor().map_err(|e| e.to_string())?;
        if size.width > 0 && size.height > 0 {
            let diameter = (2.0 * radius * scale).round() as i32;
            // SetWindowRgn clips the native acrylic layer as well as the webview.
            // Windows owns the region only after a successful call.
            unsafe {
                let region = if square {
                    std::ptr::null_mut()
                } else {
                    let r = CreateRoundRectRgn(
                        0,
                        0,
                        size.width as i32 + 1,
                        size.height as i32 + 1,
                        diameter,
                        diameter,
                    );
                    if r.is_null() {
                        return Err("Could not create window mask".into());
                    }
                    r
                };
                if SetWindowRgn(hwnd, region, 1) == 0 {
                    if !region.is_null() {
                        DeleteObject(region);
                    }
                    return Err("Could not apply window mask".into());
                }
            }
        }
    }
    Ok(radius)
}

fn main() {
    let (tx, rx) = mpsc::channel::<Request>();
    std::thread::spawn(move || audio_thread(rx));
    tauri::Builder::default()
        .manage(tx)
        .manage(Library::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_drag::init())
        .invoke_handler(tauri::generate_handler![
            scan,
            waveform,
            reveal,
            audio,
            window_radius
        ])
        .run(tauri::generate_context!())
        .expect("Asai failed to launch");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recursive_index_and_peaks() {
        let temp = std::env::temp_dir().join(format!(
            "asai-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let child = temp.join("Pack/Drums");
        std::fs::create_dir_all(&child).unwrap();
        let mut wav = b"RIFF".to_vec();
        wav.extend(16036u32.to_le_bytes());
        wav.extend(b"WAVEfmt ");
        wav.extend(16u32.to_le_bytes());
        for n in [1u16, 1] {
            wav.extend(n.to_le_bytes())
        }
        for n in [8000u32, 16000] {
            wav.extend(n.to_le_bytes())
        }
        for n in [2u16, 16] {
            wav.extend(n.to_le_bytes())
        }
        wav.extend(b"data");
        wav.extend(16000u32.to_le_bytes());
        for i in 0..8000 {
            wav.extend(if i == 4000 { 16384i16 } else { 0 }.to_le_bytes())
        }
        let file = child.join("Kick.WAV");
        std::fs::write(&file, wav).unwrap();
        std::fs::write(child.join("ignore.txt"), "no audio").unwrap();
        let cache = temp.join("cache.json");
        let roots = vec![temp.display().to_string(), child.display().to_string()];
        for _ in 0..2 {
            let data = index(roots.clone(), Some(&cache));
            assert_eq!(data.skipped, 0);
            assert_eq!(data.files.len(), 1);
            assert_eq!(data.files[0].seconds, 1.);
        }
        let (bins, duration) = analyze(file.to_str().unwrap()).unwrap();
        assert_eq!(duration, 1.);
        assert_eq!(bins.len(), 128);
        assert!((bins[64] - 0.5).abs() < 0.001);
        std::fs::remove_dir_all(temp).unwrap();
    }
    #[test]
    #[ignore = "set ASAI_TEST_ROOT to a local sample folder"]
    fn read_local_library() {
        let start = std::time::Instant::now();
        let data = index(vec![std::env::var("ASAI_TEST_ROOT").unwrap()], None);
        println!("Index time: {:?}", start.elapsed());
        assert!(!data.files.is_empty());
        let mut decoded = 0;
        for file in &data.files {
            if let Ok((bins, seconds)) = analyze(&file.path) {
                assert_eq!(bins.len(), 128);
                assert!(seconds > 0.);
                assert!(bins.iter().all(|v| v.is_finite()));
                let mut source = decode(&file.path).unwrap();
                source
                    .try_seek(Duration::from_secs_f64(seconds / 2.))
                    .unwrap_or_else(|e| panic!("{}: {e}", file.name));
                assert!(
                    source.next().is_some(),
                    "No sample after seek in {}",
                    file.name
                );
                decoded += 1
            } else {
                eprintln!("Could not decode {}", file.name)
            }
        }
        println!(
            "{} indexed, {} decoded, {} skipped",
            data.files.len(),
            decoded,
            data.skipped
        );
        assert_eq!(decoded, data.files.len())
    }
}

#[cfg(test)]
#[test]
#[ignore = "Plays a local sample quietly on the default output. Set ASAI_TEST_ROOT."]
fn native_playback() {
    let data = index(vec![std::env::var("ASAI_TEST_ROOT").unwrap()], None);
    let sample = data
        .files
        .iter()
        .find(|f| f.seconds > 4. && f.seconds < 12.)
        .unwrap();
    let (tx, rx) = mpsc::channel();
    let worker = std::thread::spawn(move || audio_thread(rx));
    let send = |action: &str, value: f64| {
        let (reply, wait) = mpsc::channel();
        tx.send(Request {
            action: action.into(),
            path: sample.path.clone(),
            value,
            volume: 0.035,
            pitch: if action == "pitch" { value as i8 } else { 0 },
            reply,
        })
        .unwrap();
        wait.recv_timeout(Duration::from_secs(4))
            .expect("audio thread stalled")
            .unwrap()
    };
    let delay = |ms| std::thread::sleep(Duration::from_millis(ms));
    let start = std::time::Instant::now();
    assert!(send("play", 0.).0);
    println!("Opened stream and queued audio in {:?}", start.elapsed());
    delay(250);
    let (playing, pos) = send("status", 0.);
    assert!(playing && pos > 0.05, "position {pos}");
    assert!(!send("pause", 0.).0);
    delay(50);
    let paused = send("status", 0.).1;
    delay(100);
    assert_eq!(paused, send("status", 0.).1);
    assert!(send("resume", 0.).0);
    delay(100);
    assert!(send("status", 0.).1 > paused);
    let start = std::time::Instant::now();
    for fraction in [0.5, 0.2, 0.7, 0.25, 0.1] {
        let target = sample.seconds * fraction;
        let (playing, at) = send("seek", target);
        assert!(
            playing && (at - target).abs() < 0.1,
            "seek {target} got {at}"
        );
    }
    println!("Five seeks in {:?}", start.elapsed());
    delay(100);
    let at = send("status", 0.).1;
    assert!(
        (at - sample.seconds * 0.1 - 0.1).abs() < 0.08,
        "position after scrub {at}"
    );
    assert!(send("pitch", 12.).0);
    let from = send("seek", 0.5).1;
    delay(220);
    let fast = send("status", 0.).1 - from;
    assert!((fast - 0.44).abs() < 0.09, "octave up advanced {fast}");
    let paused_at = send("pause", 0.).1;
    let (active, at) = send("pitch", -12.);
    assert!(!active && (at - paused_at).abs() < 0.05);
    assert!(send("resume", 0.).0);
    delay(220);
    let slow = send("status", 0.).1 - at;
    assert!((slow - 0.11).abs() < 0.06, "octave down advanced {slow}");
    println!("Source seconds over 220ms at +12 and -12: {fast}, {slow}");
    assert!(send("play", sample.seconds - 0.18).0);
    delay(400);
    assert!(!send("status", 0.).0);
    send("loop", 1.);
    assert!(send("play", sample.seconds - 0.12).0);
    delay(285);
    let (running, wrapped) = send("status", 0.);
    assert!(
        running && wrapped > 0.02 && wrapped < 0.4,
        "loop position {wrapped}"
    );
    assert!(send("pitch", 12.).0);
    send("seek", sample.seconds - 0.2);
    delay(235);
    let (running, wrapped) = send("status", 0.);
    assert!(
        running && wrapped > 0.02 && wrapped < 0.6,
        "pitched loop position {wrapped}"
    );
    assert!(send("loop", 0.).0);
    send("seek", sample.seconds - 0.24);
    delay(350);
    assert!(!send("status", 0.).0);
    let mut latencies = Vec::new();
    for next in data.files.iter().filter(|f| f.seconds > 1.0).take(12) {
        let (reply, wait) = mpsc::channel();
        let start = std::time::Instant::now();
        tx.send(Request {
            action: "play".into(),
            path: next.path.clone(),
            value: 0.,
            volume: 0.02,
            pitch: 0,
            reply,
        })
        .unwrap();
        assert!(
            wait.recv_timeout(Duration::from_secs(2))
                .unwrap()
                .unwrap()
                .0
        );
        latencies.push(start.elapsed());
        delay(45);
    }
    latencies.sort();
    println!(
        "Warm switch command latency, median {:?}, max {:?}",
        latencies[6], latencies[11]
    );
    assert!(send("status", 0.).1 > 0.);
    assert_eq!(send("stop", 0.), (false, 0.));
    drop(tx);
    worker.join().unwrap();
}

#[test]
fn loop_boundaries() {
    let flag = Arc::new(AtomicBool::new(true));
    let buffer = rodio::buffer::SamplesBuffer::new(1, 1000, vec![0.1, 0.2, 0.3]);
    let mut source = Audition::new(buffer, flag.clone(), 0.);
    assert_eq!(
        source.by_ref().take(7).collect::<Vec<_>>(),
        [0.1, 0.2, 0.3, 0.1, 0.2, 0.3, 0.1]
    );
    flag.store(false, Relaxed);
    assert_eq!(source.collect::<Vec<_>>(), [0.2, 0.3]);
}
