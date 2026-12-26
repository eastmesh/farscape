# Strudel web runtime

`web-1.4.0.js` is the unmodified classic script from `@strudel/web@1.4.0`, distributed under AGPL-3.0-or-later. See [LICENSE](LICENSE) and the [corresponding upstream source and build instructions](https://codeberg.org/uzu/strudel/src/commit/ef38980b1219891f536a756d5a16a15596c106e8) at tag `@strudel/web@1.4.0`.

To verify from this directory, run the following in a checkout with npm and OpenSSL.

```sh
archive=$(npm pack --silent --ignore-scripts @strudel/web@1.4.0 --pack-destination /tmp)
tar xOf "/tmp/$archive" package/dist/index.js | cmp - web-1.4.0.js
openssl dgst -sha384 -binary web-1.4.0.js | openssl base64 -A
```

`soundfonts-1.4.0.js` holds the General MIDI instrument list and loader from `@strudel/soundfonts@1.4.0`, under the same license and from the same source. Only its module imports and exports are changed. To rebuild it from the repository root:

```sh
archive=$(npm pack --silent --ignore-scripts @strudel/soundfonts@1.4.0 --pack-destination /tmp)
mkdir -p /tmp/soundfonts && tar xf "/tmp/$archive" -C /tmp/soundfonts
node tools/vendor_soundfonts.mjs /tmp/soundfonts/package | cmp - web/vendor/strudel/soundfonts-1.4.0.js
```

Each digest must match its integrity pin in `web/strudel.js`. When upgrading, check the versioned route, service worker, docs, notices generator, license, audio controller API and offline browser tests. No sample libraries are redistributed.
