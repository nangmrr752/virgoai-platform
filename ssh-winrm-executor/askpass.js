#!/usr/bin/env node
// OpenSSH askpass helper: password arrives only in this child
// process environment from the executor credential env ref.
process.stdout.write(process.env.VIRGO_SSH_PASSWORD || "");
