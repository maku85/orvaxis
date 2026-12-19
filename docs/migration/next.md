# Unreleased changes

Nothing that changes behavior has been made on the `main` branch since 0.6.2 was released. This address stays valid so links to it keep working; it lists changes that are on `main` but not yet published, and the [changelog](https://github.com/maku85/orvaxis/blob/main/CHANGELOG.md) shows them under *Unreleased*.

0.6.0, 0.6.1 and 0.6.2 have no separate upgrade guide: their changelog sections list every change and what to update. One behavior change in 0.6.1 can turn a request that used to succeed into a denial: a policy with `scope: { method: "GET" }` now also runs for `HEAD` requests answered by the `GET` route, as it should have from the start.

Looking for an upgrade guide?

- [Migrating from 0.4.0 to 0.5.0](/migration/0.4.0-to-0.5.0)
- [Migrating from 0.3.1 to 0.4.0](/migration/0.3.1-to-0.4.0) (this URL briefly held the unreleased 0.4.0 → 0.5.0 notes)
