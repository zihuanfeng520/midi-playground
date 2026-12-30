/**
 * MIDI Playground Web — Zero-Dependency ZIP (.osz / .zip) Unpacker & Standard MIDI (.mid) Exporter
 * Uses native DecompressionStream('deflate-raw') for fast client-side unpacking of:
 *   1. Original quasar098/midi-playground .zip song packs (metadata.json + audio + mainlines.mid)
 *   2. osu! .osz beatmap archives (multiple .osu difficulties + original .mp3/.ogg audio)
 */
(function (global) {
  "use strict";

  const MP = (global.MidiPlayground = global.MidiPlayground || {});

  // ---------------------------------------------------------------------------
  // 1. Minimal Standard ZIP Reader (STORE + DEFLATE via DecompressionStream)
  // ---------------------------------------------------------------------------
  async function inflateRaw(compressedBytes) {
    if (typeof global.DecompressionStream === "undefined") {
      throw new Error("目前瀏覽器不支援 DecompressionStream，無法解壓縮 ZIP/OSZ 檔案");
    }
    const ds = new global.DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const outBuf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(outBuf);
  }

  function decodeFileName(bytes) {
    try {
      return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    } catch (_) {
      let s = "";
      for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
      return s;
    }
  }

  /**
   * Unpacks a ZIP/OSZ ArrayBuffer into a Map<filename, () => Promise<Uint8Array>>
   */
  function parseZipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const len = bytes.length;

    // Locate End of Central Directory (EOCD) signature 0x06054b50
    let eocdOffset = -1;
    const minSearch = Math.max(0, len - 65557);
    for (let i = len - 22; i >= minSearch; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) {
      throw new Error("無效的 ZIP / OSZ 壓縮檔格式");
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

    const entries = new Map();
    let ptr = cdOffset;

    for (let i = 0; i < totalEntries && ptr + 46 <= len; i++) {
      const sig = view.getUint32(ptr, true);
      if (sig !== 0x02014b50) break;

      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);

      const name = decodeFileName(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith("/")) continue;

      entries.set(name, async () => {
        if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
          throw new Error(`ZIP 區塊損毀：${name}`);
        }
        const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
        const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const slice = bytes.subarray(dataStart, dataStart + compSize);

        if (method === 0) {
          return slice.slice();
        } else if (method === 8) {
          return await inflateRaw(slice);
        } else {
          throw new Error(`不支援的 ZIP 壓縮演算法 (method ${method})：${name}`);
        }
      });
    }

    return entries;
  }

  function findEntryCaseInsensitive(entries, targetName) {
    if (!targetName) return null;
    const normTarget = targetName.replace(/\\/g, "/").trim().toLowerCase();
    for (const [key, reader] of entries.entries()) {
      const normKey = key.replace(/\\/g, "/").toLowerCase();
      if (normKey === normTarget || normKey.endsWith("/" + normTarget)) {
        return { name: key, read: reader };
      }
    }
    return null;
  }

  function parseOsuMetadataAndNotes(text) {
    const lines = text.split(/\r?\n/);
    const meta = {
      title: "",
      artist: "",
      creator: "",
      version: "",
      audioFilename: "",
      bpm: 120
    };
    let section = "";
    const notes = [];
    let firstBeatLen = 0;

    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("//")) continue;
      if (line.startsWith("[") && line.endsWith("]")) {
        section = line.slice(1, -1);
        continue;
      }
      if (section === "General" && line.startsWith("AudioFilename:")) {
        meta.audioFilename = line.slice("AudioFilename:".length).trim();
      } else if (section === "Metadata") {
        if (line.startsWith("TitleUnicode:")) meta.title = line.slice(13).trim() || meta.title;
        else if (line.startsWith("Title:") && !meta.title) meta.title = line.slice(6).trim();
        else if (line.startsWith("ArtistUnicode:")) meta.artist = line.slice(14).trim() || meta.artist;
        else if (line.startsWith("Artist:") && !meta.artist) meta.artist = line.slice(7).trim();
        else if (line.startsWith("Creator:")) meta.creator = line.slice(8).trim();
        else if (line.startsWith("Version:")) meta.version = line.slice(8).trim();
      } else if (section === "TimingPoints" && !firstBeatLen) {
        const parts = line.split(",");
        const bl = parseFloat(parts[1]);
        if (isFinite(bl) && bl > 0) {
          firstBeatLen = bl;
          meta.bpm = Math.round(60000 / bl);
        }
      } else if (section === "HitObjects") {
        const parts = line.split(",");
        if (parts.length < 4) continue;
        // Faithful to midi-playground utils.py: circles & sliders (bits 0 or 1)
        if ((parseInt(parts[3], 10) & 3) === 0) continue;
        const ms = parseInt(parts[2], 10);
        if (!isNaN(ms)) notes.push(Math.round(ms) / 1000);
      }
    }

    return { meta, notes };
  }

  /**
   * Unpacks an .osz archive -> returns list of difficulty beatmaps + audio file reader
   */
  async function unpackOszArchive(arrayBuffer) {
    const entries = parseZipEntries(arrayBuffer);
    const difficulties = [];

    for (const [name, read] of entries.entries()) {
      if (name.toLowerCase().endsWith(".osu")) {
        const u8 = await read();
        const text = new TextDecoder("utf-8", { fatal: false }).decode(u8);
        const parsed = parseOsuMetadataAndNotes(text);
        if (parsed.notes.length > 0) {
          difficulties.push({
            fileName: name,
            title: parsed.meta.title || name.replace(/\.osu$/i, ""),
            artist: parsed.meta.artist || "Unknown",
            creator: parsed.meta.creator || "Mapper",
            version: parsed.meta.version || "Normal",
            audioFilename: parsed.meta.audioFilename,
            bpm: parsed.meta.bpm || 120,
            notes: parsed.notes
          });
        }
      }
    }

    if (difficulties.length === 0) {
      throw new Error("OSZ 檔案內找不到任何有效的 .osu 譜面");
    }

    // Sort by note density (easy -> hard)
    difficulties.sort((a, b) => a.notes.length - b.notes.length);

    // Find matching audio file
    let audioEntry = findEntryCaseInsensitive(entries, difficulties[0].audioFilename);
    if (!audioEntry) {
      for (const [name, read] of entries.entries()) {
        if (/\.(mp3|ogg|wav|m4a)$/i.test(name)) {
          audioEntry = { name, read };
          break;
        }
      }
    }
    const audioBytes = audioEntry ? await audioEntry.read() : null;

    return {
      type: "osz",
      difficulties,
      audioName: audioEntry ? audioEntry.name : null,
      audioBytes
    };
  }

  /**
   * Unpacks an original quasar098/midi-playground .zip song pack (metadata.json + audio + song_file)
   * OR falls back gracefully if it's a generic zip containing .osu or .mid + .mp3
   */
  async function unpackMidiPlaygroundZip(arrayBuffer) {
    const entries = parseZipEntries(arrayBuffer);
    const metaEntry = findEntryCaseInsensitive(entries, "metadata.json");

    if (metaEntry) {
      const metaText = new TextDecoder("utf-8").decode(await metaEntry.read());
      const meta = JSON.parse(metaText);
      const songEntry = findEntryCaseInsensitive(entries, meta.song_file);
      const audioEntry = findEntryCaseInsensitive(entries, meta.audio_file || meta.song_file);
      if (!songEntry) throw new Error(`ZIP 中找不到譜面檔：${meta.song_file}`);
      const songBytes = await songEntry.read();
      const audioBytes = audioEntry ? await audioEntry.read() : songBytes;
      return {
        type: "midiplayground-zip",
        name: meta.name || "Untitled Song",
        artist: meta.artist || meta.author || "Unknown",
        mapper: meta.mapper || "",
        musicOffset: Number(meta.music_offset || 0),
        songFileName: songEntry.name,
        audioFileName: audioEntry ? audioEntry.name : songEntry.name,
        songBytes,
        audioBytes
      };
    }

    // Fallback: check if ZIP actually contains .osu files (renamed .osz)
    for (const name of entries.keys()) {
      if (name.toLowerCase().endsWith(".osu")) {
        return await unpackOszArchive(arrayBuffer);
      }
    }

    // Fallback: pick a .mid + optional .mp3/.wav inside generic zip
    let midEntry = null;
    let audioEntry = null;
    for (const [name, read] of entries.entries()) {
      const low = name.toLowerCase();
      if (low.endsWith(".mid") || low.endsWith(".midi")) {
        // Prefer *-mainlines.mid if present!
        if (!midEntry || low.includes("mainline")) midEntry = { name, read };
      } else if (/\.(mp3|wav|ogg|m4a)$/i.test(low)) {
        audioEntry = { name, read };
      }
    }
    if (!midEntry) {
      throw new Error("ZIP 檔內找不到 metadata.json、.osu 或 .mid 檔案");
    }
    const songBytes = await midEntry.read();
    const audioBytes = audioEntry ? await audioEntry.read() : songBytes;
    return {
      type: "midiplayground-zip",
      name: midEntry.name.replace(/\.[^.]+$/, ""),
      artist: "ZIP Archive",
      mapper: "",
      musicOffset: 0,
      songFileName: midEntry.name,
      audioFileName: audioEntry ? audioEntry.name : midEntry.name,
      songBytes,
      audioBytes
    };
  }

  // ---------------------------------------------------------------------------
  // 2. Standard MIDI File (SMF Format 0) Exporter — for Basic Pitch AI Output!
  // ---------------------------------------------------------------------------
  function writeVLQ(out, value) {
    let v = Math.max(0, Math.round(value));
    const buf = [v & 0x7F];
    while ((v >>= 7) > 0) buf.push((v & 0x7F) | 0x80);
    for (let i = buf.length - 1; i >= 0; i--) out.push(buf[i]);
  }

  /**
   * Exports an array of note objects { time, dur, pitch (0..127), vel (0..1) } to a Blob (.mid)
   */
  function exportNotesToMidiBlob(noteEvents, bpm = 120) {
    const ppq = 480;
    const tempoUs = Math.round(60000000 / Math.max(40, Math.min(240, bpm || 120)));
    const secToTick = (sec) => Math.max(0, Math.round((sec * 1e6 * ppq) / tempoUs));

    const events = [];
    for (const n of noteEvents) {
      const pitch = Math.max(21, Math.min(108, Math.round(n.pitch ?? 60)));
      const vel = Math.max(20, Math.min(127, Math.round((n.vel ?? 0.8) * 127)));
      const startTick = secToTick(n.time);
      const endTick = Math.max(startTick + 30, secToTick(n.time + (n.dur || 0.2)));
      events.push({ tick: startTick, status: 0x90, d1: pitch, d2: vel });
      events.push({ tick: endTick, status: 0x80, d1: pitch, d2: 0 });
    }
    events.sort((a, b) => a.tick - b.tick || a.status - b.status);

    const track = [];
    // Tempo meta event
    track.push(0x00, 0xFF, 0x51, 0x03, (tempoUs >> 16) & 0xFF, (tempoUs >> 8) & 0xFF, tempoUs & 0xFF);

    let lastTick = 0;
    for (const ev of events) {
      writeVLQ(track, ev.tick - lastTick);
      track.push(ev.status, ev.d1, ev.d2);
      lastTick = ev.tick;
    }
    // End of track
    track.push(0x00, 0xFF, 0x2F, 0x00);

    const header = [
      0x4D, 0x54, 0x68, 0x64, // MThd
      0x00, 0x00, 0x00, 0x06,
      0x00, 0x00,             // Format 0
      0x00, 0x01,             // 1 track
      (ppq >> 8) & 0xFF, ppq & 0xFF
    ];

    const trkLen = track.length;
    const trkHeader = [
      0x4D, 0x54, 0x72, 0x6B, // MTrk
      (trkLen >>> 24) & 0xFF,
      (trkLen >>> 16) & 0xFF,
      (trkLen >>> 8) & 0xFF,
      trkLen & 0xFF
    ];

    return new Blob([new Uint8Array([...header, ...trkHeader, ...track])], { type: "audio/midi" });
  }

  MP.ZipMidi = {
    unpackOszArchive,
    unpackMidiPlaygroundZip,
    parseOsuMetadataAndNotes,
    exportNotesToMidiBlob
  };
})(window);
