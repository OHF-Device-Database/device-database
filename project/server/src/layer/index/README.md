## structure

```
├── entities
│   ├── brands
│   │   ├── 41
│   │   │   └── 42
│   │   │       ├── 41423942-68d6-4498-866b-79ea0e174db9
│   │   │       │   └── v1-name.json
│   │   │       └── 41424e61-876b-406b-93e7-476fb00eb747
│   │   │           └── v1-name.json
│   │   └── 52
│   │       └── 2f
│   │           └── 522f6647-40a2-475c-ba32-8c3dd554c0f5
│   │               ├── v1-alias-of.json → entity:brand:41423942-68d6-4498-866b-79ea0e174db9
│   │               └── v1-name.json
│   ├── categories
│   │   ├── air-conditioner
│   │   │   ├── v1-highlights.json
│   │   │   ├── v1-matter-device-types.json
│   │   │   ├── v1-name
│   │   │   │   └── en.json
│   │   │   └── v1-parent.json → entity:category:climate-control
│   │   ├── climate-control
│   │   │   └── v1-name
│   │   │       └── en.json
│   │   ├── entertainment
│   │   │   └── v1-name
│   │   │       └── en.json
│   │   ├── fan
│   │   │   ├── v1-matter-device-types.json
│   │   │   ├── v1-name
│   │   │   │   └── en.json
│   │   │   └── v1-parent.json → entity:category:climate-control
│   │   ├── hvac
│   │   │   ├── v1-matter-device-types.json
│   │   │   ├── v1-name
│   │   │   │   └── en.json
│   │   │   └── v1-parent.json → entity:category:climate-control
│   │   ├── lighting
│   │   │   ├── v1-highlights.json → [trait:device:v1-fitting, trait:device:v1-brightness]
│   │   │   ├── v1-matter-device-types.json
│   │   │   └── v1-name
│   │   │       ├── de.json
│   │   │       └── en.json
│   │   ├── power-and-energy
│   │   │   ├── v1-matter-device-types.json
│   │   │   └── v1-name
│   │   │       └── en.json
│   │   └── tv
│   │       ├── v1-matter-device-types.json
│   │       ├── v1-name
│   │       │   └── en.json
│   │       └── v1-parent.json → entity:category:entertainment
│   └── devices
│       ├── 45
│       │   └── d6
│       │       ├── 45d6565b-b3ee-412d-8e43-f74e34222d50
│       │       │   ├── v1-brand.json → entity:brand:41423942-68d6-4498-866b-79ea0e174db9
│       │       │   ├── v1-categories.json → [entity:category:lighting]
│       │       │   └── v1-name.json
│       │       └── 45d6718c-bb96-4a86-b646-94418980cb88
│       │           ├── v1-brand.json → entity:brand:41423942-68d6-4498-866b-79ea0e174db9
│       │           ├── v1-categories.json → [entity:category:air-conditioner, entity:category:fan]
│       │           ├── v1-name.json
│       │           └── v1-overview
│       │               ├── de.json
│       │               ├── en.json
│       │               └── fr.json
│       └── eb
│           └── 23
│               └── eb23a53a-e447-4f8d-8755-68ab6c6307d2
│                   ├── v1-brand.json → entity:brand:522f6647-40a2-475c-ba32-8c3dd554c0f5
│                   ├── v1-categories.json → [entity:category:climate-control]
│                   ├── v1-duplicate-of.json → entity:device:45d6565b-b3ee-412d-8e43-f74e34222d50
│                   └── v1-name.json
└── traits
    ├── brands
    │   ├── v1-alias-of
    │   │   ├── definition.jsonc
    │   │   └── translations
    │   │       └── en.json
    │   └── v1-name
    │       ├── definition.jsonc
    │       └── translations
    │           ├── de.json
    │           └── en.json
    ├── categories
    │   ├── v1-name
    │   │   ├── definition.jsonc
    │   │   └── translations
    │   │       ├── de.json
    │   │       ├── en.json
    │   │       └── fr.json
    │   ├── v1-matter-device-types
    │   │   ├── definition.jsonc
    │   │   └── translations
    │   │       └── en.json
    │   ├── v1-parent
    │   │   ├── definition.jsonc
    │   │   └── translations
    │   │       └── en.json
    │   ├── v1-wants
    │   │   ├── definition.jsonc
    │   │   └── translations
    │   │       └── en.json
    │   └── v1-highlights
    │       ├── definition.jsonc
    │       └── translations
    │           ├── en.json
    │           └── nl.json
    └── devices
        ├── v1-overview
        │   ├── definition.jsonc
        │   └── translations
        │       ├── de.json
        │       ├── en.json
        │       └── fr.json
        ├── v1-brand
        │   ├── definition.jsonc
        │   └── translations
        │       └── en.json
        ├── v1-categories
        │   ├── definition.jsonc
        │   └── translations
        │       └── en.json
        ├── v1-duplicate-of
        │   ├── definition.jsonc
        │   └── translations
        │       └── en.json
        ├── v1-fitting
        │   ├── definition.jsonc
        │   └── translations
        │       └── en.json
        ├── v1-brightness
        │   ├── definition.jsonc
        │   └── translations
        │       ├── de.json
        │       └── en.json
        └── v1-name
            ├── definition.jsonc
            └── translations
                ├── de.json
                ├── en.json
                └── nl.json
```

- trait definitions are `definition.jsonc`, allowing comments
- every other file (translations, values, links) is `.json`
- trait values are encoded as follows

  | encoding             | path                                                      | contents                                                                                              |
  | -------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
  | `value`              | `<trait>.json`                                            | `{ "value": "foo", "source": { "kind": "inferred" } }`                                                |
  | `value`              | `<trait>.json`, `values` in order with `pattern.multiple` | `{ "values": ["zigbee", "thread"], "source": { "kind": "inferred" } }`                                |
  | `link`               | `<trait>.json`                                            | `{ "link": "entity:brand:<id>", "source": { "kind": "community" } }`                                  |
  | `link`               | `<trait>.json`, `links` in order with `pattern.multiple`  | `{ "links": ["entity:category:bulb", "entity:category:lighting"], "source": { "kind": "inferred" } }` |
  | `multilingual-value` | `<trait>/<language>.json`, one per language               | `{ "value": "Bulb with adjustable white.", "source": { "kind": "community" } }`                       |

- `<language>` placeholders are bcp 47 tags in canonical form, e.g. `en`, `de-CH`
- links (`→` above) refer to their target by `<scheme>:<kind>:<id>` as of the trait's resource, e.g. `entity:brand:<id>` of `entity-brand`, `trait:device:<id>` of `trait-device`, and carry a `source` like values do

## traits

each living at `traits/devices/<id>/` with `definition.jsonc` and at a minimum `translations/en.json`

- identifiers are kebab-case, option identifiers as well
- min / max pairs are folded into `range` traits, except where only an upper bound exists
- `definition.jsonc` holds type, unit, bounds and option identifiers, `translations/<language>.json` holds label, description and option titles
- a picker's `resource` states what it picks from through its `type`, which alone determines the encoding of its values: `internal` resources living in the tree (`entity-brand`, `entity-device`, `entity-category`, `trait-device`) are linked, `external` ones (`csa-vendor`, `category-ha`, `matter-device-type`) and `none` (static options) are picked by id

definition types, `$schema` omitted from the examples:

- `toggle`: boolean, encoding `value`
  ```json
  { "type": "toggle" }
  ```
  `<trait>.json`
  ```json
  { "value": true, "source": { "kind": "inferred" } }
  ```
- `number`: single number, optional `unit`, `pattern.step` (`1` for integers) and `pattern.bounds` (inclusive, either side open), encoding `value`
  ```json
  {
    "type": "number",
    "pattern": {
      "step": 1,
      "bounds": { "min": 1 }
    }
  }
  ```
  `<trait>.json`
  ```json
  { "value": 4, "source": { "kind": "community" } }
  ```
- `range`: min / max pair within `pattern.bounds`, either side open when absent, optional `unit`, encoding `value`
  ```json
  {
    "type": "range",
    "unit": "%",
    "pattern": {
      "bounds": { "min": 0, "max": 100 }
    }
  }
  ```
  `<trait>.json`
  ```json
  { "value": { "min": 10, "max": 90 }, "source": { "kind": "community" } }
  ```
- `text`: free text, `pattern.multiline`, `pattern.length`, `pattern.regex` (with `kind` `whole` matching the value as a whole, e.g. urls), encoding `value`, `multilingual-value` when `translated`
  ```json
  {
    "type": "text",
    "translated": true,
    "pattern": { "multiline": true }
  }
  ```
  `<trait>/en.json`
  ```json
  { "value": "Bulb with adjustable white.", "source": { "kind": "community" } }
  ```
- `picker`, resource `none`: one of static `options` (titles in `translations/<language>.json` under `options.<id>.title`), several with `pattern.multiple` (held as `values` in place of a `value`), encoding `value`
  ```json
  {
    "type": "picker",
    "resource": { "type": "none" },
    "options": [{ "id": "first" }, { "id": "second" }],
    "pattern": { "multiple": false }
  }
  ```
  `<trait>.json`
  ```json
  { "value": "first", "source": { "kind": "community" } }
  ```
- `picker`, resource `external` (`id` one of `csa-vendor`, `category-ha`, `matter-device-type`): ids of resources outside the tree, encoding `value`, held as `values` with `pattern.multiple`
  ```json
  {
    "type": "picker",
    "resource": { "type": "external", "id": "csa-vendor" },
    "pattern": { "multiple": true }
  }
  ```
  `<trait>.json`
  ```json
  { "values": [4107, 4447], "source": { "kind": "database", "value": "csa" } }
  ```
- `picker`, resource `internal` (`id` one of `entity-brand`, `entity-device`, `entity-category`, `trait-device`): entities or traits living in the tree, encoding `link`, holding `links` in place of a `link` with `pattern.multiple`
  ```json
  {
    "type": "picker",
    "resource": { "type": "internal", "id": "entity-category" },
    "pattern": { "multiple": true }
  }
  ```
  `<trait>.json`
  ```json
  {
    "links": ["entity:category:bulb", "entity:category:lighting"],
    "source": { "kind": "inferred" }
  }
  ```

## github

the repository is read through installation of a github app (or as oauth app), pushes reach the server through a webhook

```sh
INDEX_GITHUB_OWNER='<owner>'
INDEX_GITHUB_REPOSITORY='<repository>'
INDEX_GITHUB_BRANCH='main'                    # optional, default `main`
INDEX_GITHUB_CALLBACK_SECRET='<secret>'       # webhook secret
INDEX_GITHUB_APP_CLIENT_ID='<client id>'      # optional along with the private key
INDEX_GITHUB_APP_PRIVATE_KEY='<base64>'       # base64 encoded pem
INDEX_GITHUB_OAUTH_CLIENT_ID='<client id>'    # optional along with the client secret
INDEX_GITHUB_OAUTH_CLIENT_SECRET='<secret>'
```

- explicitly required `INDEX_GITHUB_*` variables need to be set, otherwise the index isn't synced and the webhook answers `500`
- `INDEX_GITHUB_APP_*` takes precedence over `INDEX_GITHUB_OAUTH_*`
- without either, requests are unauthenticated and heavily rate-limited (60 per hour)

### app

1. create: _settings → developer settings → github apps → new github app_ of the account owning the repository (_organization settings_ for organizations)
   - permissions

     | scope        | permission          | access              |
     | ------------ | ------------------- | ------------------- |
     | repository   | contents            | read-write          |
     | repository   | metadata            | read-only (implied) |
     | repository   | pull requests       | read-write          |
     | repository   | repository creation | read-write          |
     | organization | members             | read-only           |
     | account      | watching            | read-only           |

2. credentials, on the app's _general_ page
   - _client id_ → `INDEX_GITHUB_APP_CLIENT_ID`
   - _private keys → generate a private key_ → `INDEX_GITHUB_APP_PRIVATE_KEY`, base64 encoded on a single line: `base64 < app.private-key.pem` (macOS), `base64 -w0 < app.private-key.pem` (linux)
3. install: _install app_ on the app's page (`https://github.com/apps/<app-slug>/installations/new`) → account owning the repository → _only select repositories_ → the repository
   - in organizations only owners install, members request installations owners approve
   - permissions added later have to be accepted by the installation

requests authenticate with an installation access token, created through a json web token signed with the private key

- `404` looking up the installation → the app isn't installed on the repository
- `401` → client id and private key don't match

### oauth app

alternative to a github app, requests carry the oauth app's client credentials

1. create: _settings → developer settings → oauth apps → new oauth app_, homepage and callback url are required but unused
2. credentials, on the app's page
   - _client id_ → `INDEX_GITHUB_OAUTH_CLIENT_ID`
   - _generate a new client secret_ → `INDEX_GITHUB_OAUTH_CLIENT_SECRET`

### webhook

the secret is a random string shared by github and the server, e.g. 32 random bytes hex encoded

```sh
openssl rand -hex 32
```

- set as `INDEX_GITHUB_CALLBACK_SECRET` and entered as _secret_ of the webhook below
- github doesn't show it again once saved, rotating it means updating both sides, deliveries failing verification (`400`) in between

either of

- repository: _repository settings → webhooks → add webhook_
  - _payload url_: `https://<host>/api/v1/callback/vendor/github/webhook`
  - _content type_: `application/json`, form encoded payloads aren't unwrapped, pushes would be answered `204` without syncing
  - _secret_: `INDEX_GITHUB_CALLBACK_SECRET`
  - _which events_: just the push event
- app: _webhook_ of the app activated with the same url and secret, subscribed to _push_ events only (_permissions & events → subscribe to events_, offered through the _contents_ permission), delivered for repositories the app is installed on, the repository webhook removed

deliveries are verified through `x-hub-signature-256`, github only sends it when a secret is configured

- `400`: signature missing or not matching the secret
- `204`: anything but a push to the tracked branch (e.g. `ping`)
- `202`: push to the tracked branch, synced in the background (github gives up on deliveries after 10 seconds)
- `503`: index not seeded yet, see below

recent deliveries and their responses are listed on the webhook's page, deliveries can be redelivered from there

## seeding

walking a repository from scratch through github's rest api, or the dcl ledger through an observer node, requires too many requests to do on demand. an index is therefore seeded offline into a database domain. both sources can be seeded into the same domain, which is laid out when absent and resumed from when present.

### github

```sh
INDEX_GITHUB_APP_CLIENT_ID='<client id>' \
INDEX_GITHUB_APP_PRIVATE_KEY="$(base64 < '<app>.private-key.pem')" \
./tool.sh index-seed-github \
  --domain '<path>/index' \
  --owner '<owner>' \
  --repository '<repository>'
```

- optional: `--branch` (default `main`), `--interval` milliseconds between requests (default `1000`)
- authenticated as installation of the github app when `INDEX_GITHUB_APP_*` is set (private key base64 encoded, as the server reads it), as oauth app when `INDEX_GITHUB_OAUTH_*` is, heavily rate-limited unauthenticated requests otherwise
- requests are serialized and spaced out, rate limits are waited out (`x-ratelimit-reset`, `retry-after`, exponential backoff otherwise)
- rerunning against an existing database resumes from its latest indexed commit
- commits are applied at once at the end of a run, an interrupted run loses its progress

### git

as github, walking a clone on the filesystem through the `git` binary instead, commits carry no author

```sh
./tool.sh index-seed-git \
  --domain '<path>/index' \
  --repository '<clone>'
```

- optional: `--branch` (default `main`)

### dcl

```sh
./tool.sh index-seed-dcl --domain '<path>/index'
```

- optional: `--url` rest endpoint of a node (default public mainnet node `https://on.dcl.csa-iot.org`), `--interval` milliseconds between requests (default `500`)
- a full walk lists vendors, models and compliance, then fetches versions per model and each version individually, ~20k requests → hours
- the full walk isn't consistent to a single height, the script syncs a second time to pick up txs that landed during the walk
- rerunning against a seeded database only refetches entries touched by txs past its stored height
- the full walk is applied at once at the end of a run, an interrupted run loses its progress

### placing

- with the server stopped, seed into `<DATABASE_DOMAIN_INDEX_PATH>` directly, or replace it with a seeded domain
- `<domain>/current/db` is left self-contained (checkpointed, without `db-wal`), placed alone at `<DATABASE_DOMAIN_INDEX_PATH>/initial/db` before first start the domain lays out `current -> initial` around it

### availability

#### github

- the index is available once `history` holds at least one commit
- unavailable → the github webhook answers `503`, nothing is synced
- available → synced on startup to pick up commits pushed in the meantime, and on every webhook delivery afterwards

#### dcl

- enabled through `INDEX_DCL_ENABLE` (default `false`), node set through `INDEX_DCL_URL` (default `https://on.dcl.csa-iot.org`), disabled → never synced
- available once `external_dcl_sync` holds its row, i.e. after a seed
- unavailable → the hourly sync is skipped with a warning
- available → synced hourly at `:30`, refetching entries touched by txs past the stored height

## export

derived devices are mapped onto the structure above, to be contributed to the repository.

```sh
./tool.sh index-export \
  --derived '<path>/derived.db' \
  --output '<directory>'
```

- optional: `--index` index database (e.g. `<domain>/current/db` of a seeded domain), `--include-indexed` also exports what is indexed already
- devices present in the index (as read by `fromIndex`, i.e. carrying at least one trait with a well-formed definition) are left out (without an index nothing counts as indexed)
- derived device identifiers are stable, used as device identifiers as is
- trait definitions and categories are seeded from `export/seed` (`traits/`, `entities/categories/`), traits present in `head_trait_definition` are left out
- seed files are `.json`, definitions `.jsonc`, exported verbatim
