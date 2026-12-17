'use strict';
// Keep the standalone Termux diagnostic aligned with the installer.
const report=require('../../commercial/sqlite-preflight').checkStorage(require('node:os').tmpdir());
console.log(JSON.stringify(report));
if(!report.ok)process.exitCode=1;
