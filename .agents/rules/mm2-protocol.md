# MicroMonsta 2 Hardware and Protocol Specifications

## Forward-Only Firmware Policy (Mandatory)

- **Target Firmware:** The editor targets the current MicroMonsta 2 firmware (**v3.1.x+**) exclusively for all UI, parameter ranges, NRPN control, SysEx transmission, and `.syx` export.
- **Strictly Prohibited:** Do NOT add or restore firmware-mode overrides or selectors, UI feature hiding or dimming for older firmware, legacy outbound or inbound NRPN or CC translation tables (such as `V2_NRPN_MAP` or v3.0 source-index shift shims), incompatibility detectors, or SysEx downgrade converters (`convertV3toV2`, `convertV31toV30`).
- **Strictly Permitted Legacy Scope (2 exceptions only):**
  1. One-way import and upgrade conversion of legacy `.syx` patch and bank files (v2.x 176-byte and v3.0 `0x30` or `0x11`) into canonical v3.1 (`0x31`).
  2. Hardware firmware detection on incoming SysEx or `0x3F` replies solely to block unsafe outbound writes, disable Live Sync, and direct users to the official Audiothingies Firmware Updater (`https://www.audiothingies.com/tools/micromonsta2_updater/`).
- **Future Firmware Releases:** When a newer MicroMonsta 2 firmware ships, advance the canonical internal format to the newest firmware and add a one-way import upgrade converter only. Never introduce dual-firmware runtime modes.

## Protocol Details

- **SysEx Preset Size:** Official MM2 sound program dumps are strictly **216 bytes** long (v2.x legacy dumps are 176 bytes).
- **Firmware Format Bytes:** Canonical internal format is **v3.1 (`0x31`)**; one-way import upgrades v3.0 (`0x30`) and pre-release (`0x11`) dumps by shifting modulation source indices `>= 4` by `+2` to accommodate `Release Velocity` (4) and `MPE Slide` (5).
- **v3.1 Public Queries and Responses:**
  - `0x7F` -> `0x3F` (11 bytes, major/minor/patch) + `0x0F` STATUS (`00 OK`, `01 BUSY`, `02 INVALID`, `03 ERROR`).
  - `0x48` -> `0x08` (44 bytes, 35 SYSTEM settings; edited via NRPN `2048–2082` on Layer A's channel) + `0x0F` STATUS.
  - `0x49` -> `0x09` (219/429/439 bytes, unified Mono/Bitimbral/COMBI RAM state and save addresses) + `0x0F` STATUS; unsolicited `0x19` notifications update state without `0x0F` STATUS when `NRPN + SysEx` feedback is enabled.
  - `0x71` -> `0x31` (536 bytes, 48 x 11-byte printable ASCII wavetable names) + `0x0F` STATUS; non-blocking (no audio mute).
  - Addressed transfers: `0x44`/`0x04` (219-byte addressed RAM program), `0x45`/`0x05` (438-byte COMBI RAM + NRPN `1024–1034`), and EEPROM bank operations `0x63`/`0x23` (218-byte program) and `0x64`/`0x24` (438-byte COMBI), flagging Bank 3/4 COMBI overlaps (`C00–C99`).
  - Serialize v3.1 SysEx queries one at a time and wait for `0x0F` STATUS before sending the next command.
  - Wavetable audio cannot be exported from hardware and flash transfer remains exclusive to Audiothingies' official Wavetable Utility (use standard 33x512 mono RIFF WAV files).
- **Single-Layer Scope:** Standalone program dumps use 216-byte (`0x01`/`0x02`/`0x03`), 219-byte addressed RAM (`0x04`), or 218-byte EEPROM (`0x23`) payloads.
- **Timbral Modes:** The synth operates in Monotimbral, Bitimbral, or Combi mode (detected directly via `0x49 -> 0x09` / `0x19`, or via `0x42` probe fallback on pre-handshake connections).
- **NRPN Control:** High-resolution (`long`, 8-bit/14-bit) parameters require both Data MSB (CC 6) and Data LSB (CC 38) and apply only on CC 38; 7-bit parameters apply immediately on CC 6. Track CC 99/98/6 independently per MIDI channel. COMBI (`1024–1034`) and SYSTEM (`2048–2082`) NRPNs are shared and restricted to Layer A's channel (Ch 1 in MPE).
