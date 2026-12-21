# End-to-end tests

These drive the real desktop app (debug build) with WebDriver against a local fake of Mojang, Fabric, Modrinth, Adoptium and Microsoft login. They were written for the Linux build machine Claude used, so the paths at the top of each script point there; change them to run elsewhere.

- `java/src`: a stand-in Minecraft client, Fabric loader and server (prints realistic logs, answers server commands)
- `build_fixtures.py`: builds the fake download mirror with correct SHA-1 hashes
- `mock.py`: serves the mirror and fakes the login/Xbox/Minecraft API responses
- `test_app.py`: 18 steps: sign-in, create, play, crash + fix, mods + dependencies, pre-launch check, modpack, Java auto-download, server hosting, skins (copy by name, poses, rename, wear), capes (providers, switch official cape, designer, elytra, player lookup), render studio (pose by hand, render, save PNG), your own HDRI (add, render, remove), persistence

Debug builds read `AETHERIS_MIRROR=http://127.0.0.1:8765` to send all traffic to the mock. Release builds ignore it.
