+++
title = "Log: Dec 23, 2026"
date = "2026-12-23T11:39:35+04:00"
# 100-160 characters: LinkedIn warns below 100, search results cut off after about 160.
description = ""
tags = []
draft = true
+++

**Dangling DNS, $3 a subdomain.** Intruder [took over five US Treasury subdomains](https://www.intruder.io/research/taking-over-us-treasury-subdomains-for-3-each)
using regular AWS Elastic IPs. Names like `ftp.treasury.gov` and `rdgw.treasury.gov` still had A records pointing
at addresses that had gone back to AWS. Whoever gets one of those addresses next can serve their own content on
the name and get a TLS certificate for it.

They raised the Elastic IP quota to 25 per region, which doesn't need a support case, and kept allocating and
releasing addresses across regions, matching each one against A records from bug bounty scopes. In 48 hours they
went through about 450,000 addresses and matched 28 live records, almost half of them government. Intruder puts the
cost at about $3 per takeover. AWS then blocked the account from allocating Elastic IPs, but the claimed addresses
could still be moved to another account in the same organization.

AWS told them it has no plans to change anything, since the DNS records are the customer's responsibility. I found
no change on the AWS side since then. The [Route 53 docs](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-to-ec2-instance.html)
already say to delete the DNS record when you release an Elastic IP. The Treasury records are gone now.

Check your DNS zones regularly and remove records that point at things you no longer own: released IPs, deleted
buckets, old load balancers, cancelled SaaS accounts. Delete the record in the same change that removes the resource.

---

**The TV that knew it was being tested.** I watched [this RTINGS video](https://www.youtube.com/watch?v=1Lka-hNXP74)
and got angry. They test TVs, and they found their own name inside LG's firmware. The TV recognized their motion test
and fixed the picture only then. Real shows still looked choppy. They changed the test background from black to dark
gray, and the fix stopped working.

My first thought was: who else does this? Any product with firmware can learn a popular test, and reviewers often run
the same test on every product. Take Vacuum Wars. What if vacuum makers tune their robots to pass those tests? I have
no proof that anyone does, but before this video I wouldn't have asked.

LG has since released an update, and RTINGS says it fixes real shows too. Good, but it's harder for me to trust reviews
now. The reviewer can be honest and still get fooled by the product.

---

**Claude Desktop was checking my computer.** Or it could have been. A researcher
[found a hidden module](https://github.com/LiteLoaderCC/LiteloaderCC/blob/main/docs/device-check-umber-finch-conclusions.md)
in the app, called Umber Finch. It can read hardware IDs, open ports, proxy settings and antivirus status, and count
key presses and mouse actions for five seconds. It counts them, but doesn't record which keys.

The module was encrypted, and the key came from the server. Anthropic
[says](https://x.com/addyosmani/status/2137276318526148657) it was a test on some accounts to catch account farms and
resellers, that it didn't read chats, and that it's now off.

I understand fighting abuse. But I use this app every day, and I had to learn about this from a stranger on X. Tell me
what you collect and why, before you do it.

The app had no switch for this check. If you don't want to rely on a promise, use Claude in the browser. Claude Code has
separate telemetry, which you can turn off in `~/.claude/settings.json`:

```json
{ "env": { "DISABLE_TELEMETRY": "1", "DISABLE_ERROR_REPORTING": "1" } }
```
