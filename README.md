# XtreamServers VPN - Windows i Mac aplikacija

Electron aplikacija, dizajn kao xtreamservers.com. Tunel koristi zvanicni WireGuard za Windows (ukljucen kill switch).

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
Rezultat: `dist\XtreamServers VPN Setup 1.0.0.exe`

`npm run dist` pre pravljenja installera sam preuzme **wstunnel** (stealth mod) u `vendor\wstunnel.exe`.
Ako preuzimanje ne uspe, installer se ipak napravi, ali je stealth mod u aplikaciji iskljucen.

Opciono: stavi zvanicni WireGuard installer u `vendor\wireguard-amd64.msi`
(https://download.wireguard.com/windows-client/). Tada tvoj installer sam instalira WireGuard ako ga korisnik nema.

## Font (opciono)
Za identican font kao na sajtu, ubaci Geist fontove (besplatni, OFL licenca, https://github.com/vercel/geist-font) u `renderer/fonts/`:
`Geist-Variable.woff2` i `GeistMono-Variable.woff2`. Bez njih aplikacija koristi Segoe UI.

## Podesavanja
- Adresa API-ja: `src/api.js` (BASE)
- Link ka portalu: `src/main.js` (PORTAL_URL) i `renderer/index.html`
- Verzija: `package.json` (version)

## Napomene
- Aplikacija trazi administratorska prava (UAC) pri pokretanju, jer pokrece WireGuard servis.
- Bez code-signing sertifikata Windows SmartScreen prikazuje upozorenje pri instalaciji.
  Sa sertifikatom: u package.json pod "win" dodaj "certificateFile" i "certificatePassword" (ili koristi signtool).
- Konfiguracija tunela se cuva u C:\ProgramData\XtreamVPN (pristup samo SYSTEM i Administrators) i brise se pri diskonekciji.
- Token i privatni kljuc su sifrovani Windows DPAPI-jem.

---

# Mac verzija

Isti kod, isti izgled. Mac aplikacija se pravi na GitHub-ovom Mac serveru (GitHub Actions), pa ti Mac nije potreban.

## Kako napraviti .dmg
1. Napravi **privatni** repozitorijum na GitHub-u (npr. `xtreamservers-vpn`).
2. Uploaduj ceo ovaj folder u repozitorijum (Add file -> Upload files, ili `git push`).
   Folder `.github/workflows/` mora da bude ukljucen.
3. Na GitHub-u: **Actions -> Build macOS app -> Run workflow**.
4. Posle ~10 minuta: otvori zavrseni run, dole pod **Artifacts** preuzmi `XtreamServers-VPN-mac`.
   Unutra je `XtreamServers-VPN-1.0.0.dmg` (radi na Intel i Apple Silicon Mac-ovima).

Za privatne repozitorijume GitHub daje besplatne minute mesecno; Mac minuti se racunaju 10x, sto je dovoljno za oko 15-20 build-ova mesecno.

## Kako radi na Mac-u
- Uz aplikaciju idu WireGuard alati (wireguard-go i wg), build-ovani iz zvanicnog izvornog koda.
- Pri prvom pokretanju aplikacija instalira mali sistemski helper u `/Library/PrivilegedHelperTools/xtreamvpn`
  (macOS jednom trazi lozinku). Posle toga povezivanje radi bez lozinke.
- Kill switch: pf firewall pravila - ako tunel padne, internet je blokiran dok se VPN ne iskljuci u aplikaciji.
- DNS se prebacuje na VPN DNS i vraca na staro pri diskonekciji. IPv6 je blokiran dok je VPN aktivan.
- Uklanjanje helpera: `sudo /Library/PrivilegedHelperTools/xtreamvpn/xtreamvpn-ctl uninstall`

## Potpis aplikacije
Bez Apple Developer naloga aplikacija je potpisana "ad-hoc". Korisnik pri prvom otvaranju dobija poruku
da Apple ne moze da proveri aplikaciju. Resenje za korisnika:
System Settings -> Privacy & Security -> dole "XtreamServers VPN was blocked" -> **Open Anyway**.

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
