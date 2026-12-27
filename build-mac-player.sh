#!/bin/sh
# Makes ../mac-player.user.js, which holds your private key. Keep it out of this folder.
cd "$(dirname "$0")" || exit 1
KEY=$(sed -nE 's/.*save\.html#k=([A-Za-z0-9_-]+).*/\1/p' ../my-links.txt | head -1)
[ -n "$KEY" ] || { echo "No key in ../my-links.txt"; exit 1; }
{ cat <<'HEAD'
// ==UserScript==
// @name        Glasses Tube player
// @namespace   glasses-tube
// @version     1.0
// @description In a tab opened with #glasses, sends YouTube to your glasses. Does nothing in any other tab.
// @match       https://www.youtube.com/*
// @run-at      document-end
// @inject-into page
// @noframes
// ==/UserScript==
(() => {
if (location.hash!=='#glasses' && !sessionStorage.getItem('glasses-tube')) return;
HEAD
echo "const SECRET = '$KEY';"
echo "(function(exports, module, define){"; cat peerjs.min.js; echo; echo "}).call(window);"
echo "const Peer = window.Peer;"
sed "s/^'use strict';//" link.js; sed "s/^'use strict';//" mic.js; cat mac-player.js; echo "})();"; } > ../mac-player.user.js
echo "made ../mac-player.user.js"
