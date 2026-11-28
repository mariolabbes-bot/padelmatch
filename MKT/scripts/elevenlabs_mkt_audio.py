#!/usr/bin/env python3
"""
PadelMatch MKT — ElevenLabs High-Impact Sports Voiceover & Court Audio Mixer
Generates studio-quality Spanish sports narration via ElevenLabs API (eleven_multilingual_v2),
mixes it with realistic carbon padel racket ball impacts, glass wall rebounds, and a 120 BPM
stadium electronic beat, and exports the final 1080x1080 H.264 MP4 video for Instagram & Facebook.
"""

import os
import sys
import json
import math
import wave
import struct
import random
import urllib.request
import urllib.error
import subprocess

def load_api_key() -> str:
    import re
    # 1. Environment variable
    if os.environ.get("ELEVENLABS_API_KEY"):
        return os.environ["ELEVENLABS_API_KEY"].strip()
    # 2. Project .env or ~/.env
    env_paths = [
        "/Volumes/MI SSD/PROYECTOS ACTIVOS/PADEL MATCH/.env",
        os.path.expanduser("~/.env"),
        "/Volumes/MI SSD/PROYECTOS ACTIVOS/derecho/.env",
    ]
    for p in env_paths:
        if os.path.exists(p):
            found_key = ""
            with open(p, "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()
                # Check if there is an sk_ token anywhere in the file
                sk_matches = re.findall(r"sk_[A-Za-z0-9]{20,100}", content)
                if sk_matches:
                    return sk_matches[-1]
                for line in content.splitlines():
                    line = line.strip()
                    if line.startswith("ELEVENLABS_API_KEY="):
                        val = line.split("=", 1)[1].strip().strip('"').strip("'")
                        if val:
                            found_key = val
            if found_key:
                return found_key
    return ""

def fetch_elevenlabs_tts(text: str, out_mp3_path: str, api_key: str, voice_id: str = "pNInz6obpgDQGcFmaJgB") -> bool:
    """
    Calls ElevenLabs v1/text-to-speech/{voice_id} using eleven_multilingual_v2.
    Default voice_id: Adam / Antoni / energetic multilingual sports narrator.
    """
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128"
    payload = {
        "text": text,
        "model_id": "eleven_multilingual_v2",
        "voice_settings": {
            "stability": 0.45,
            "similarity_boost": 0.82,
            "style": 0.55,
            "use_speaker_boost": True
        }
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "xi-api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg"
        },
        method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = resp.read()
            with open(out_mp3_path, "wb") as f:
                f.write(data)
        return True
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="ignore")
        print(f"[ElevenLabs API HTTP {e.code}]: {err_body}", file=sys.stderr)
        return False
    except Exception as e:
        print(f"[ElevenLabs Error]: {e}", file=sys.stderr)
        return False

def build_campaign_audio_and_mp4(campaign_dir: str, voice_id: str = "pNInz6obpgDQGcFmaJgB", force_refetch: bool = False):
    api_key = load_api_key()
    if not api_key:
        print("ERROR: ELEVENLABS_API_KEY not found in ~/.env or project .env", file=sys.stderr)
        sys.exit(2)

    phrases = [
        "¡Cuarenta, treinta! Punto de oro en juego. Olvídate de discutir la cuenta en la cancha.",
        "Controla el marcador desde tu reloj inteligente, con árbitro por voz y modo Smart TV.",
        "¿Falta uno para tu partido? Cierra canchas en múltiplos de cuatro y sube tu ranking ELO.",
        "Juega como profesional hoy. Entra gratis en Padel Match punto web punto app."
    ]

    sr = 44100
    voice_clips_samples = []

    # 1. Fetch or reuse cached ElevenLabs voice clips and measure their exact duration
    for idx, text in enumerate(phrases):
        mp3_tmp = f"/tmp/eleven_pm_{idx}.mp3"
        wav_tmp = f"/tmp/eleven_pm_{idx}.wav"
        if force_refetch or not os.path.exists(wav_tmp) or os.path.getsize(wav_tmp) < 1000:
            print(f"Generating ElevenLabs voice clip {idx+1}/4: '{text}'...")
            ok = fetch_elevenlabs_tts(text, mp3_tmp, api_key, voice_id)
            if not ok:
                print("Failed to fetch from ElevenLabs API.", file=sys.stderr)
                sys.exit(1)
            subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16@44100", "-c", "1", mp3_tmp, wav_tmp], check=True)
        with wave.open(wav_tmp, "r") as vwf:
            frames = vwf.readframes(vwf.getnframes())
            samples = struct.unpack(f"<{len(frames)//2}h", frames)
            voice_clips_samples.append(samples)
            dur_s = len(samples) / sr
            print(f"  Clip {idx+1} exact duration: {dur_s:.2f}s")

    # 2. Compute strictly sequential, NON-OVERLAPPING slide timeline:
    # Each slide = 0.35s intro (racket hit) + exact voice duration + 0.75s outro pause
    slide_starts = []
    voice_starts = []
    cursor_t = 0.0
    for idx, samples in enumerate(voice_clips_samples):
        slide_starts.append(cursor_t)
        v_start = cursor_t + 0.38
        voice_starts.append(v_start)
        v_dur = len(samples) / sr
        slide_dur = 0.38 + v_dur + 0.72
        cursor_t += slide_dur

    total_sec = cursor_t
    slide_starts.append(total_sec)
    print("Sequential Slide Boundaries (seconds):", [round(x, 2) for x in slide_starts])

    n_samples = int(sr * total_sec) + sr
    audio = [0.0] * n_samples
    voice_track = [0.0] * n_samples

    # 3. Place each ElevenLabs voice clip strictly sequentially on voice_track (ZERO overlap!)
    for idx, samples in enumerate(voice_clips_samples):
        s0 = int(voice_starts[idx] * sr)
        for i, smp in enumerate(samples):
            if s0 + i < n_samples:
                voice_track[s0 + i] = (smp / 32768.0) * 0.94

    # 4. Carbon padel racket hits + glass rebound ONLY at the exact start of each slide transition
    def add_racket_hit(t0, vol=0.65):
        s0 = int(t0 * sr)
        dur = int(0.13 * sr)
        for i in range(dur):
            if s0 + i >= n_samples:
                break
            t = i / sr
            freq = 195.0 * math.exp(-t * 14.0) + 48.0
            env = math.exp(-t * 24.0)
            noise = (random.random() * 2 - 1) * math.exp(-t * 45.0) * 0.42
            audio[s0 + i] += vol * (math.sin(2 * math.pi * freq * t) * env + noise)
        g0 = int((t0 + 0.22) * sr)
        gdur = int(0.10 * sr)
        for i in range(gdur):
            if g0 + i >= n_samples:
                break
            t = i / sr
            freq = 125.0 * math.exp(-t * 12.0) + 40.0
            env = math.exp(-t * 28.0)
            audio[g0 + i] += vol * 0.38 * math.sin(2 * math.pi * freq * t) * env

    for st in slide_starts[:-1]:
        add_racket_hit(st + 0.03, 0.65)

    # 5. Subtle 120 BPM sporty stadium background pulse
    notes = [110.0, 110.0, 130.81, 146.83, 110.0, 110.0, 164.81, 146.83]
    total_beats = int(total_sec / 0.5)
    for beat in range(total_beats):
        b0 = int(beat * 0.5 * sr)
        freq = notes[beat % len(notes)]
        bdur = int(0.30 * sr)
        for i in range(bdur):
            if b0 + i >= n_samples:
                break
            t = i / sr
            env = math.exp(-t * 11.0)
            kick = math.sin(2 * math.pi * (92.0 * math.exp(-t * 25.0) + 42.0) * t) * math.exp(-t * 18.0) * (0.24 if beat % 2 == 0 else 0.08)
            synth = (math.sin(2 * math.pi * freq * t) + 0.3 * math.sin(2 * math.pi * freq * 2 * t)) * env * 0.06
            audio[b0 + i] += kick + synth

    # 6. Combine background court audio (ducked when voice is active) + sequential voice_track
    final_samples = int(sr * total_sec)
    mixed = [0.0] * final_samples
    for i in range(final_samples):
        v = voice_track[i]
        bg = audio[i] * (0.32 if abs(v) > 0.005 else 0.85)
        mixed[i] = max(-0.98, min(0.98, v + bg))

    wav_path = os.path.join(campaign_dir, "padelmatch_sonido_cancha.wav")
    with wave.open(wav_path, "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        packed = bytearray()
        for val in mixed:
            packed.extend(struct.pack("<h", int(val * 32767)))
        wf.writeframes(packed)
    print(f"Clean Sequential ElevenLabs WAV saved ({total_sec:.2f}s):", wav_path)

    # 7. Save individual per-slide WAV files AND timeline metadata for HTML viewer & MP4 builder
    for idx in range(4):
        s_start = int(slide_starts[idx] * sr)
        s_end = int(slide_starts[idx + 1] * sr)
        slide_wav = os.path.join(campaign_dir, f"audio_slide_{idx+1}.wav")
        with wave.open(slide_wav, "w") as swf:
            swf.setnchannels(1)
            swf.setsampwidth(2)
            swf.setframerate(sr)
            spacked = bytearray()
            for val in mixed[s_start:s_end]:
                spacked.extend(struct.pack("<h", int(val * 32767)))
            swf.writeframes(spacked)

    # 8. Write dynamic Swift MP4 builder matching the exact slide_starts timestamps!
    swift_code = f"""import Foundation
import AVFoundation
import CoreGraphics
import ImageIO

let dest = "{campaign_dir}"
let slideNames = [
    "carrusel_1_portada.jpg",
    "carrusel_2_smartwatch_voz.jpg",
    "carrusel_3_comunidad_grupos_elo.jpg",
    "carrusel_4_cta_lanzamiento.jpg"
]
let slideBoundaries: [Double] = {[round(x, 3) for x in slide_starts]}
let tempVideoPath = "/tmp/padelmatch_video_only.mp4"
let finalMp4Path = dest + "/padelmatch_carrusel_con_sonido.mp4"
let wavPath = dest + "/padelmatch_sonido_cancha.wav"

try? FileManager.default.removeItem(atPath: tempVideoPath)
try? FileManager.default.removeItem(atPath: finalMp4Path)

let width = 1080
let height = 1080
let writer = try! AVAssetWriter(outputURL: URL(fileURLWithPath: tempVideoPath), fileType: .mp4)
let settings: [String: Any] = [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: width,
    AVVideoHeightKey: height
]
let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
let adaptor = AVAssetWriterInputPixelBufferAdaptor(
    assetWriterInput: input,
    sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32ARGB),
        kCVPixelBufferWidthKey as String: width,
        kCVPixelBufferHeightKey as String: height
    ]
)
writer.add(input)
writer.startWriting()
writer.startSession(atSourceTime: .zero)

func loadCGImage(_ path: String) -> CGImage? {{
    let url = URL(fileURLWithPath: path) as CFURL
    guard let src = CGImageSourceCreateWithURL(url, nil) else {{ return nil }}
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}}

func makeBuffer(from cgImage: CGImage) -> CVPixelBuffer? {{
    var pxBuffer: CVPixelBuffer?
    CVPixelBufferCreate(kCFAllocatorDefault, width, height, kCVPixelFormatType_32ARGB, nil, &pxBuffer)
    guard let buffer = pxBuffer else {{ return nil }}
    CVPixelBufferLockBaseAddress(buffer, [])
    let data = CVPixelBufferGetBaseAddress(buffer)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    let ctx = CGContext(
        data: data,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue
    )
    ctx?.draw(cgImage, in: CGRect(x: 0, y: 0, width: width, height: height))
    CVPixelBufferUnlockBaseAddress(buffer, [])
    return buffer
}}

let fps: Int32 = 30
for (idx, name) in slideNames.enumerated() {{
    if let img = loadCGImage(dest + "/" + name), let buf = makeBuffer(from: img) {{
        let startFrame = Int(slideBoundaries[idx] * Double(fps))
        let endFrame = Int(slideBoundaries[idx + 1] * Double(fps))
        var f = startFrame
        while f < endFrame {{
            if input.isReadyForMoreMediaData {{
                let time = CMTime(value: CMTimeValue(f), timescale: fps)
                adaptor.append(buf, withPresentationTime: time)
                f += 6
            }} else {{
                Thread.sleep(forTimeInterval: 0.01)
            }}
        }}
    }}
}}

input.markAsFinished()
let sem = DispatchSemaphore(value: 0)
writer.finishWriting {{ sem.signal() }}
sem.wait()

let comp = AVMutableComposition()
let vAsset = AVURLAsset(url: URL(fileURLWithPath: tempVideoPath))
let aAsset = AVURLAsset(url: URL(fileURLWithPath: wavPath))

if let vTrack = vAsset.tracks(withMediaType: .video).first,
   let compV = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) {{
    try? compV.insertTimeRange(CMTimeRange(start: .zero, duration: vAsset.duration), of: vTrack, at: .zero)
}}
if let aTrack = aAsset.tracks(withMediaType: .audio).first,
   let compA = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) {{
    try? compA.insertTimeRange(CMTimeRange(start: .zero, duration: vAsset.duration), of: aTrack, at: .zero)
}}

if let exporter = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetHighestQuality) {{
    exporter.outputURL = URL(fileURLWithPath: finalMp4Path)
    exporter.outputFileType = .mp4
    let expSem = DispatchSemaphore(value: 0)
    exporter.exportAsynchronously {{ expSem.signal() }}
    expSem.wait()
}}
print("Final synchronized MP4 ready at:", finalMp4Path)
"""
    with open("/tmp/make_mp4.swift", "w", encoding="utf-8") as sf:
        sf.write(swift_code)
    subprocess.run(["swift", "/tmp/make_mp4.swift"], check=True)

if __name__ == "__main__":
    default_dir = "/Volumes/MI SSD/PROYECTOS ACTIVOS/PADEL MATCH/MKT/03_activos_publicados/2026-11-28_lanzamiento_oficial_carrusel"
    target_dir = sys.argv[1] if len(sys.argv) > 1 else default_dir
    v_id = sys.argv[2] if len(sys.argv) > 2 else "pNInz6obpgDQGcFmaJgB"
    build_campaign_audio_and_mp4(target_dir, v_id)
