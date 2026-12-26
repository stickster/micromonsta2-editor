# MicroMonsta 2 Public v3.1 Protocol Reference

Target firmware: **v3.1+** (`SYSEX_V3_1_FW_ID = 0x31`). Hex for SysEx opcodes/bytes; decimal for offsets (starting at `F0 = 0`), lengths, NRPN/CC numbers, and min/max raw values. All SysEx replies and feedback are USB-only; DIN and USB share the receive parser.

## 1. SysEx Transport and Command Inventory

Framing: `F0 00 21 22 4D 02 <cmd> <payload> F7` (no checksum, no device ID; data bytes `00-7F`).

| Cmd | Payload | Total bytes | Direction and meaning |
| :--- | :--- | :--- | :--- |
| `01`, `02`, `03` | `<fmt> <207 params>` | 216 (V3), 176 (V2) | Legacy RAM load: A, B, active layer (retains save addr) |
| `04` | `<layer> P` | 219 | Load addressed RAM program (`00`=A, `01`=B) or reply to `44`; no EEPROM write |
| `05` | `C` | 438 | Load addressed RAM COMBI or reply to `45`; no EEPROM write |
| `08` | `31 <35 SYSTEM bytes>` | 44 | Reply to `48` (read-only; ignored on receipt) |
| `09` | `<mode> <active obj>` | 219 / 429 / 439 | Reply to `49` (read-only; ignored on receipt) |
| `0F` | `<result>` | 9 | STATUS completion (`00` OK, `01` BUSY, `02` INVALID, `03` ERROR) |
| `19` | `<mode> <active obj>` | 219 / 429 / 439 | Unsolicited panel notification (when feedback = `NRPN + SysEx`); **no STATUS** |
| `23` | `P` | 218 | Read reply from `63` or **write** addressed EEPROM program |
| `24` | `C` | 438 | Read reply from `64` or **write** addressed EEPROM COMBI |
| `31` | `48 x (11-byte ASCII)` | 536 | Reply to `71`: wavetable names slots `0-47` (`7 + 11 * slot`); no audio cut |
| `3F` | `<maj> <min> <patch>` | 11 | Reply to `7F`: firmware release version at offsets 7, 8, 9 |
| `41`, `42`, `43` | empty | 8 | Legacy RAM read: A, B, active layer -> replies with `03` |
| `44` | `<layer>` (`00`/`01`) | 9 | Read addressed RAM program -> replies with `04 <layer> P` + STATUS |
| `45` | empty | 8 | Read full RAM COMBI -> replies with `05 C` + STATUS |
| `48` | empty | 8 | Read SYSTEM RAM -> replies with `08` + STATUS |
| `49` | empty | 8 | Read active RAM state by SYSTEM mode -> replies with `09` + STATUS |
| `63` | `<bank> <program>` | 10 | Read EEPROM program -> replies with `23 P` + STATUS (brief audio cut) |
| `64` | `<combi>` | 9 | Read EEPROM COMBI -> replies with `24 C` + STATUS (brief audio cut) |
| `71` | empty | 8 | Read 48 wavetable names -> replies with `31` + STATUS |
| `7F` | empty | 8 | Read firmware version -> replies with `3F` + STATUS |

**Serialization and error rules:**
- No pipelining or request IDs: serialize commands and wait for `0F` STATUS after every request (a command received while an operation is outstanding is ignored without STATUS).
- Recommended connect order: `7F` (`3F`) -> `48` (`08`) -> `49` (`09`) -> `71` (`31`). Repeat `48` and `49` (plus `71` if wavetable names are used) on reconnect. Query `49` after Program Change or remote SYSTEM mode change.
- Targeting `B` with `02`/`04`/`42`/`44 01` returns `0F 02` (`INVALID`) when `B` is inactive (SYSTEM Monotimbral or COMBI Only A). Host RAM loads during an active panel preview return `0F 01` (`BUSY`).
- No STATUS is emitted for `08`, `09`, `19`, `3F`, `0F`, aborted frames, CC/NRPN, or MTS tuning dumps. Do not loop output into input (echoed `23`/`24` writes EEPROM).

## 2. Reusable Blocks `P` (210B), `C` (430B), `09`/`19`, and `SYSTEM 08`

- **`P` block (210 bytes):** `<bank 0-4> <program 0-99> <progFmt> <207 param bytes>`
  - Valid `<progFmt>` on import: `0x31` (v3.1), `0x30` (v3.0), `0x11` (pre-release v3); output always `0x31`.
  - In `04` (219B): `layer` at 7, `bank` at 8, `program` at 9, `fmt` at 10, params at `11-217` (`legacyOffset + 3`).
  - In `23` (218B): `bank` at 7, `program` at 8, `fmt` at 9, params at `10-216` (`legacyOffset + 2`).
- **`09` / `19` active RAM dump:** offset 7 = `mode` (`00` Mono -> 219B `00 P_A`; `01` Bitimbral -> 429B `01 P_A P_B`, `P_B` starts at 218; `02` COMBI -> 439B `02 C`, all COMBI offsets +1 vs `05`/`24`).
- **`C` block (430 bytes, used in `05`/`24` = 438B):**
  - Offset 7: COMBI number (`0-99`); offset 8: COMBI format (`31`); offsets `9-20`: 12 COMBI common bytes; offset 21: Prog A format; `22-228`: Prog A params (`legacy + 14`); offset 229: Prog B format; `230-436`: Prog B params (`legacy + 222`); 437: `F7`.
  - **EEPROM address space:** Programs bank `0-4`, prog `0-99` (`slot = bank * 100 + prog`). Standalone `P000-P299` = banks `0-2`. **Banks 3 and 4 alias COMBI parts:** `Cnn A` = slot `300 + 2*nn`, `Cnn B` = slot `301 + 2*nn`.

### COMBI Common Bytes (`05`/`24` offsets 9-20, NRPN 1024-1034)
- `9` / `1024`: COMBI mode (`0` Only A, `1` Multi A+B, `2` Stack A+B, `3` Split A+B)
- `10` / `1025`: Split note (`12-127`)
- `11` / `1026`: Mix A (`40-88`, `raw - 64`: -24..+24)
- `12` / `1027`: Mix B (`40-88`, `raw - 64`: -24..+24)
- `13-14` / `1028`: COMBI tempo (**2 bytes / 8-bit NRPN**, `0-255`, `raw + 40`: 40-295 BPM)
- `15` / `1029`: Transpose A (`62-66`, `raw - 64`: -2..+2 oct)
- `16` / `1030`: Transpose B (`62-66`, `raw - 64`: -2..+2 oct)
- `17-20` / `1031-1034`: Pitch bend, Mod wheel, Aftertouch, Sustain pedal assignments (`0` A+B, `1` A, `2` B)

### SYSTEM RAM (`08` offsets 8-42, NRPN 2048-2082; 35 single-byte settings)
`08` format byte = `31` at offset 7. `08` is read-only; restore via individual NRPN edits on A's channel (send `2049` channel last, wait for panel hold SYSTEM save).
- `8`/`2048`: System mode (`0` Mono, `1` Bitimbral, `2` COMBI)
- `9`/`2049`: MIDI ch / MPE (`0-14` = A on ch 1-15 and B on next ch; `15` = MPE)
- `10`/`2050`: MIDI feedback (`0` Off, `1` CC, `2` NRPN, `3` NRPN + SysEx)
- `11`/`2051`: Clock source (`0` Int, `1` DIN, `2` USB); `12`/`2052`: Arp beat sync (`0`/`1`)
- `13`/`2053`: MPE bend (`0-96`); `14`/`2054`: MPE CC74 tgt (`0` Matrix, `1` Cutoff, `2` Modwhl); `15`/`2055`: MPE CC74 mode (`0` Abs, `1` Rel)
- `16`/`2056`: Rel vel (`0`/`1`); `17`/`2057`: Audio out (`0` Stereo, `1` Mono A:L B:R); `18`/`2058`: Master tune (`0-13`, +432 Hz)
- `19`/`2059`: LCD contrast (`0-127`); `20`/`2060`: Btn hold (`0-3`); `21`/`2061`: Pot mode (`0` Jump, `1` Scale)
- `22-24`/`2062-2064`: Pot 1-3 assign (`1-59`); `25-28`/`2065-2068`: Enc 1-4 assign (`1-59`)
- `29`/`2069`: Int kbd (`0`/`1`); `30`/`2070`: Kbd src (`0` SYSTEM, `1` PROGRAM, `2` PROGRAM A); `31`/`2071`: Kbd MIDI in (`0`/`1`)
- `32`/`2072`: Kbd key (`0-11`); `33`/`2073`: Kbd scale (`0-20`); `34`/`2074`: Kbd oct (`61-67`, `raw - 64`)
- `35`/`2075`: Chord exp (`0`/`1`); `36-42`/`2076-2082`: Chord types 1-7 (`0-63`)

## 3. NRPN, CC, and Channel Routing Rules

- **NRPN format:** `CC 99 = MSB`, `CC 98 = LSB` (`NRPN = 128*MSB + LSB`), then:
  - **7-bit:** `CC 6 = raw` only (`CC 38` ignored for 7-bit params).
  - **8-bit (ranges > 127):** `CC 6 = floor(raw / 128)`, then `CC 38 = raw % 128` (both required; applies on `CC 38`).
  - SysEx 2-byte encoding uses the same split (`high7 = floor(raw / 128)`, `low7 = raw % 128`).
  - Wait-free edits: NRPN/CC writes emit no STATUS and no echo; query SysEx to read back.
- **Address blocks:** `0` deselect; `1-187` Program; `1024-1034` COMBI; `2048-2082` SYSTEM. COMBI and SYSTEM NRPNs only work on **layer A's channel** (ch 1 in MPE).
- **MPE routing:** Ch 1 = master A (ch 2-16 members in Mono / COMBI Only A; ch 2-8 A and ch 9-15 B in two-zone modes with ch 16 = master B). In MPE Stack/Split (1 zone), B accepts **NRPN only on ch 16** (direct CCs for B disabled).
- **Bank/Program Change:** Standard `CC 0 (MSB)` -> `CC 32 (LSB)` -> `Program Change` (`bank 0-4`, `prog 0-99`; `combi 0-99` ignores bank). No STATUS or `19` feedback emitted on PC.
- **Program NRPN `1-187` to Legacy SysEx Offset (`8-214`) Summary:**
  - `1-8` (`8-15`): `LAY_NAME_1..8` (32-122) | `9` (`16`): `LAY_CATEGORY` (0-15) | `10-16` (`17-23`): `LAY_POT1..3`/`ENC1..4_ASSIGN` (0-59)
  - `17` (`24`): `LAY_MASTER_VOLUME` (40-88) | **`18` (`25`, 2B): `LAY_TEMPO` (0-255, +40 BPM)**
  - `19-24` (`27-32`): Voice detune/osc detune/pan spread/glide/pb down (52-64)/pb up (0-12) | `25-26` (`33-34`): Env1/Env2 vel sens
  - `27-38` (`35-46`): Osc 1 (algo 0-15, shape, tune 40-88, fine 39-89), Osc 2 (algo 0-59, ...), Osc 3 (algo 0-59, ...)
  - `39-42` (`47-50`): Mixer Osc1/2/3/Noise
  - **`43` (`51`, 2B): `FILTER_FREQ` (0-255)** | `44` (`53`): `FILTER_RESO` | **`45` (`54`, 2B): `FILTER_ENV2` (29-227)** | `46-47` (`56-57`): Tracking (0-100), FM
  - `48-49` (`58-59`): Reserved 1-2 (0 only) | `50` (`60`): `DRIVE_VOICE` (0=off, 1-127)
  - `51-62` (`61-72`): Env 1, Env 2, Env 3 ADSR (1B each)
  - `63-71` (`73-84`): LFO 1-3 (`wave` 0-18, `mode` 0-3, **`speed` 2B** 0-157: 0-127 free, 128-157 synced)
  - `72-95` (`85-108`): Matrix 1-12 `SRC` (0-46) / `DST` (0-44) | **`96-107` (`109-132`, 2B each): Matrix 1-12 `AMT` (29-227)**
  - `108-114` (`133-139`): Mult A1/B1/A2/B2 (0-42), Lag Src (0-42), Lag Amt, Mod Knob
  - `115-119` (`140-144`): Delay Fdbk/Lvl, Reverb Decay/Mod/Lvl | **`120` (`145`, 2B): `IFX_EQ` (29-227)** | **`121` (`147`, 2B): `DLY_PARAM1` (0-133)**
  - `122-126` (`149-153`): Arp type (0-7), speed (0-9), stepseq dest (0-1), polarity (0-1), gate | `127-139` (`154-166`): Vce mode/unison, pan mode, Env1-3 reset, Reserved3 (0), Osc phase reset, Filter algo/char, Chorus, Delay type, Reserved4 (0)
  - `140-175` (`167-202`): Arp on, latch, oct (0-3), len (0-15 = +1), steps 1-16 (0-11), step mods 1-16 (0-3)
  - `176-187` (`203-214`): Kbd MIDI in, key (0-11), chord expand, oct (61-67), scale (0-20), chord types 1-7 (0-63)

## 4. Microtuning and Legacy Conversions

- **Microtuning (MTS non-realtime bulk dump):** `F0 7E <dev 00|7F> 08 01 <prog> <16B name> <128 x (note, fracHi, fracLo)> <csum> F7` (applied streaming; checksum/len unchecked; `7F 7F 7F` unsupported; write-only).
- **Legacy v2/v3.0:** Import/upgrade only (`V2` = 176B, `V1` = 152B unsupported). Never emit downgrade payloads or add v3.0 compatibility modes (see `.agents/rules/mm2-protocol.md`).
