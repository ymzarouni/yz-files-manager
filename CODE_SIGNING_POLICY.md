# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io),
certificate by [SignPath Foundation](https://signpath.org).

Only artifacts built by GitHub Actions from tagged releases of this public
repository are submitted for signing. Locally built binaries are never
signed. Every signing request is manually approved before a release is
signed.

## Team roles

- Authors / committers: [@ymzarouni](https://github.com/ymzarouni)
- Reviewers: [@ymzarouni](https://github.com/ymzarouni) — every pull
  request from a non-committer is reviewed by a team member before merging
- Approvers: [@ymzarouni](https://github.com/ymzarouni) — approves each
  signing request before a release is signed

<!-- USER TO CONFIRM before applying: (1) @ymzarouni is the correct and only
     team member for all three roles; (2) MFA is enabled on the GitHub
     account and will be enabled on the SignPath account. SignPath requires
     MFA for every team member on both. -->

All team members use multi-factor authentication on both GitHub and
SignPath.

## Privacy policy

This program will not transfer any information to other networked systems
unless specifically requested by the user or the person installing or
operating it. YZ Files Manager has no telemetry and no accounts. Network
features (FTP, network locations) connect only to servers the user adds.
