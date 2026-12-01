# VPN aplikacija za Windows i Mac (white-label: KoDDoS VPN, XtreamServers VPN)

Electron aplikacija. Tunel na Windows-u koristi zvanicni WireGuard za Windows (ukljucen kill switch), na Mac-u ugradjeni wireguard-go.
Jedan kod, vise brendova - svaki brend je jedan folder u `brands/`.

## Brendovi

| Brend | Folder | Izgled | Panel | Klijenti |
|---|---|---|---|---|
| KoDDoS VPN | `brands/koddos` | svetla tema, plava #0071E1 | vpn.xtreamservers.com | koddos.net/clients |
| XtreamServers VPN | `brands/xtreamservers` | tamna tema, narandzasta #ff4f00 | vpn.xtreamservers.com | portal.xtreamservers.com |

Izbor brenda (pre `npm start` ili `npm run dist`):
```
npm run brand koddos
npm run brand xtreamservers
```
Skripta kopira brend u `brand/` (aplikacija ga cita), ikonice u `build/` i `assets/`, i podesava ime i appId u `package.json`.

Svaki brend ima svoja interna imena (Windows servis `WireGuardTunnel$KoDDoSVPN`, podaci u `C:\ProgramData\KoDDoSVPN`,
Mac helper u `/Library/PrivilegedHelperTools/koddosvpn`), pa KoDDoS i XtreamServers aplikacija mogu biti instalirane na istom racunaru.

### Novi brend (npr. za kupca)
1. Kopiraj `brands/koddos` u `brands/<ime>`.
2. U `brand.json` promeni: `name`, `company`, `packageName`, `appId`, `panelUrl`, `portalUrl`, `website`,
   `tunnelName` (slova i brojevi), `macHelper` (mala slova i brojevi), `tagline`.
3. Zameni `logo.svg` (u naslovnoj traci, visina `logoHeight`), `icon.png` (1024x1024), `icon-256.png`, `icon.ico`,
   `tray-on.png` i `tray-off.png` (32x32).
4. U `theme.css` promeni boje (`--brand`, `--brand-rgb`, `--bg`...). Svetla tema: kao `brands/koddos/theme.css`; tamna: kao `brands/xtreamservers/theme.css`.
5. `npm run brand <ime>`.

## Sta treba na Windows racunaru za build
- Node.js LTS (https://nodejs.org), sa podrazumevanim opcijama instalacije
- WireGuard za Windows (https://www.wireguard.com/install/), za testiranje

## Pokretanje u razvoju
Otvori **Command Prompt kao Administrator** (aplikacija upravlja VPN servisom), pa u folderu projekta:
```
npm install
npm start
```

## Pravljenje installera
```
npm run dist
```
Rezultat: `dist\KoDDoS VPN Setup 1.0.0.exe` (ime aktivnog brenda)

Bez Windows racunara: GitHub -> Actions -> **Build Windows app** -> Run workflow -> upisi brend (`koddos`).
Gotov installer je pod **Artifacts** (`koddos-vpn-windows`).

Windows verzija nema stealth mod (wstunnel): Microsoft Defender ga oznacava kao `Trojan:Win32/Kepavll!rfn` (lazna uzbuna),
pa ga installer ne sadrzi i opcija se u aplikaciji ne prikazuje. Za mreze koje blokiraju VPN klijenti koriste AmneziaWG.
Mac verzija i dalje ima stealth mod (`node scripts/fetch-wstunnel.js darwin` u Mac workflow-u).

Opciono: stavi zvanicni WireGuard installer u `vendor\wireguard-amd64.msi`
(https://download.wireguard.com/windows-client/). Tada tvoj installer sam instalira WireGuard ako ga korisnik nema.

## Font (opciono)
Bez fontova aplikacija koristi Segoe UI (Windows) / San Francisco (Mac). Za identican font kao na sajtu ubaci u `renderer/fonts/`:
- XtreamServers: `Geist-Variable.woff2` i `GeistMono-Variable.woff2` (https://github.com/vercel/geist-font)
- KoDDoS: `Archivo-Variable.woff2` i `ChakraPetch-SemiBold.woff2` (Google Fonts, OFL licenca)

## Podesavanja
- Adresa panela, link ka portalu/sajtu, ime i logo: `brands/<ime>/brand.json` (pa `npm run brand <ime>`)
- Boje i font: `brands/<ime>/theme.css`
- Verzija: `package.json` (version)

## Napomene
- Aplikacija trazi administratorska prava (UAC) pri pokretanju, jer pokrece WireGuard servis.
- Bez code-signing sertifikata Windows SmartScreen prikazuje upozorenje pri instalaciji.
  Sa sertifikatom: u package.json pod "win" dodaj "certificateFile" i "certificatePassword" (ili koristi signtool).
- Konfiguracija tunela se cuva u C:\ProgramData\<tunnelName> (pristup samo SYSTEM i Administrators) i brise se pri diskonekciji.
- Token i privatni kljuc su sifrovani Windows DPAPI-jem.

---

# Mac verzija

Isti kod, isti izgled. Mac aplikacija se pravi na GitHub-ovom Mac serveru (GitHub Actions), pa ti Mac nije potreban.

## Kako napraviti .dmg
1. Napravi **privatni** repozitorijum na GitHub-u (npr. `vpn-app`).
2. Uploaduj ceo ovaj folder u repozitorijum (Add file -> Upload files, ili `git push`).
   Folder `.github/workflows/` mora da bude ukljucen.
3. Na GitHub-u: **Actions -> Build macOS app -> Run workflow**.
4. Posle ~10 minuta: otvori zavrseni run, dole pod **Artifacts** preuzmi `koddos-vpn-mac`.
   Unutra je `KoDDoS-VPN-1.0.0-mac.dmg` (radi na Intel i Apple Silicon Mac-ovima). Brend biras pri pokretanju workflow-a.

Za privatne repozitorijume GitHub daje besplatne minute mesecno; Mac minuti se racunaju 10x, sto je dovoljno za oko 15-20 build-ova mesecno.

## Kako radi na Mac-u
- Uz aplikaciju idu WireGuard alati (wireguard-go i wg), build-ovani iz zvanicnog izvornog koda.
- Pri prvom pokretanju aplikacija instalira mali sistemski helper u `/Library/PrivilegedHelperTools/<macHelper>`
  (macOS jednom trazi lozinku). Posle toga povezivanje radi bez lozinke.
- Kill switch: pf firewall pravila - ako tunel padne, internet je blokiran dok se VPN ne iskljuci u aplikaciji.
- DNS se prebacuje na VPN DNS i vraca na staro pri diskonekciji. IPv6 je blokiran dok je VPN aktivan.
- Uklanjanje helpera: `sudo /Library/PrivilegedHelperTools/koddosvpn/vpn-ctl uninstall`

## Potpis aplikacije
Bez Apple Developer naloga aplikacija je potpisana "ad-hoc". Korisnik pri prvom otvaranju dobija poruku
da Apple ne moze da proveri aplikaciju. Resenje za korisnika:
System Settings -> Privacy & Security -> dole "KoDDoS VPN was blocked" -> **Open Anyway**.

Sa Apple Developer nalogom (99 $/god) aplikacija se potpisuje i notarizuje i otvara se bez upozorenja.
Tada u workflow treba dodati sertifikat (Developer ID Application) i notarizaciju.

## Licence
wireguard-go (MIT) i wg iz wireguard-tools (GPLv2) se isporucuju nepromenjeni, kao posebni programi.
Navedi to u "About"/licencama i link ka izvornom kodu (https://git.zx2c4.com/).

---

# Stealth mod

Pakuje VPN saobracaj u HTTPS (WebSocket preko TLS-a, port 443), pa ga mreze i drzave koje blokiraju VPN tesko prepoznaju.
- Ukljucuje se u aplikaciji: Settings -> Stealth mode. Ako je VPN povezan, aplikacija se odmah ponovo poveze u novom modu.
- Na serverima ga ukljucuje instalaciona skripta iz panela (Reinstalacija na postojecim serverima).
- Windows: u stealth modu WireGuard-ov kill switch nije dostupan (blokirao bi i samu stealth vezu). Mac: kill switch radi i u stealth modu.
- Rucne konfiguracije (telefon/ruter) ne podrzavaju stealth mod.
