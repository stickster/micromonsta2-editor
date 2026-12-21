# MicroMonsta 2 Hardware & Protocol Specifications

- **SysEx Preset Size:** Official MM2 sound program dumps are strictly **216 bytes** long (v2.x legacy dumps are 176 bytes).
- **Firmware Format Bytes:** Canonical internal format is **v3.1 (`0x31`)**; v3.0 (`0x30`) and pre-release (`0x11`) shift modulation source indices `>= 4` by `+2` to accommodate `Release Velocity` (4) and `MPE Slide` (5).
- **v3.1 Public Queries and Responses:**
  - `0x7F` -> `0x3F` (11 bytes, major/minor/patch) + `0x0F` STATUS (`00 OK`, `01 BUSY`, `02 INVALID`, `03 ERROR`).
  - `0x71` -> `0x31` (536 bytes, 48 x 11-byte printable ASCII wavetable names) + `0x0F` STATUS; non-blocking (no audio mute).
  - Serialize v3.1 SysEx queries one at a time and wait for `0x0F` STATUS before sending the next command.
  - Wavetable audio cannot be exported from hardware and flash transfer remains exclusive to Audiothingies' official Wavetable Utility (use standard 33x512 mono RIFF WAV files).
- **Single-Layer Scope:** Legacy SysEx dumps represent a single sound layer (Layer A or Layer B). Command byte `0x01` is Layer A; `0x02` is Layer B.
- **Deferred v3.1 Extensions (Not Yet Implemented in UI):**
  - COMBI (`0x05`/`0x24`/`0x45`/`0x64` + NRPN `1024–1034`), SYSTEM (`0x08`/`0x48` + NRPN `2048–2082`), unified active state/notifications (`0x49`/`0x09`/`0x19`), and direct EEPROM bank operations (`0x23`/`0x63`) are scheduled for future phases.
- **Timbral Modes:** The synth operates in Monotimbral, Bitimbral, or Combi mode. The editor currently detects the active mode by probing Layer B; the UI mode indicator is display-only.
- **NRPN Control:** High-resolution (`long`, 8-bit/14-bit) parameters require both Data MSB (CC 6) and Data LSB (CC 38) and apply only on CC 38; 7-bit parameters apply immediately on CC 6. Track CC 99/98/6 independently per MIDI channel.
