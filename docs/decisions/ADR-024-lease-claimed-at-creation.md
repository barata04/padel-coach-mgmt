# ADR-024: Scorer lease claimed when a match is created
Status: Accepted
Date: 2026-12-15
Supersedes: the "Claiming or taking over requires connectivity" rule in ADR-004 (claiming only; the rest of ADR-004 stands)

## Context
ADR-004 says that starting to score a match claims the scorer lease, and that claiming needs connectivity. S2 D6 made match setup a pre-match form, with Start pressed at the court, where Wi-Fi is unreliable. A lease claimed at Start would force a network connection at the worst place to need one.

## Options considered
- A. Claim the lease at Start (ADR-004 as written): needs the network courtside.
- **B. The device that creates a match holds its lease.** The lease is granted to that device when the match first reaches the server.

## Decision: Option B (owner, 2026-12-15; S3 spec D3)
- A match created on a device belongs to that device as scorer. When the match is first synced, the server records a lease for that device at epoch 1.
- Starting and scoring the match need no network on that device.
- A different device becomes the scorer only by an explicit **takeover**, which needs connectivity and increments `epoch` (as in ADR-004).
- How the previous device learns of a takeover, and what happens to its pending events, is set by the S3 spec (D4, D5). Pending events are never auto-merged.

## Consequences
- A match created on one device but meant to be scored on another needs a takeover first, while online.
- The server must accept the first batch for an unknown match only together with the match itself, and grant the lease to the sending device.
