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
