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

## matter device types

categories list the matter device types belonging to them through the `v1-matter-device-types` trait, which categorizes models of the dcl by their `deviceTypeID`.

`traits/categories/v1-matter-device-types/definition.jsonc`, picks device types by id from the external resource `matter-device-type`

```json
{
  "type": "picker",
  "resource": { "type": "external", "id": "matter-device-type" },
  "pattern": {
    "multiple": true
  }
}
```

device types and their names are generated into `matter-device-types.json` by `src/matter/device-type.ts` of the schema repository (`make out/matter-device-types.json`, symlinked into `src/data`), from simple endpoint device types in the latest `data_model/<version>/device_types` of connectedhomeip (generated from the spec)

```json
{
  "0x000a": { "name": "Door Lock" },
  "0x000b": { "name": "Door Lock Controller" },
  ...
}
```

`entities/categories/lighting/v1-matter-device-types.json`

```json
{
  "values": ["0x0100", "0x0101", "0x010c", "0x010d"],
  "source": { "kind": "database", "value": "csa" }
}
```

| category           | device types                           |
| ------------------ | -------------------------------------- |
| `air-conditioner`  | `0x0072`                               |
| `fan`              | `0x002b`                               |
| `hvac`             | `0x0300`, `0x0301`                     |
| `tv`               | `0x0023`, `0x0028`                     |
| `lighting`         | `0x0100`, `0x0101`, `0x010c`, `0x010d` |
| `power-and-energy` | `0x050c`, `0x050d`, `0x0510`           |

- ids are lower-case, zero-padded hex as written in the matter specification
- device types are listed on the most specific category only, parents cover the device types of their children through the `parent` trait
- a device type may be listed on more than one category, models of it then belong to each
- structural device types (root node `0x0016`, aggregator `0x000e`, ota provider `0x0014`, …) aren't listed, models declaring them stay uncategorized

```sql
select m.vid, m.pid, c.id as category
from external_dcl_model m
join head_category c on c.trait = 'matter-device-types' and c.language is null
join json_each(c.value) t on t.value = printf('0x%04x', m.device_type_id);
```

## home assistant categories

categories correlate with the home assistant integration category corresponding to them through the `category-ha` trait (picker, external resource `category-ha`).

`entities/categories/thermostat/category-ha.json`

```json
{
  "value": "climate.thermostats_heating",
  "source": { "kind": "community" }
}
```

- ids are those manifests reference, subcategories prefixed with their parent (`<parent>.<sub>`)

- unlike integration categorization (`haCategoryMapping`), which only places integrations in a category their ha category safely covers (e.g. `climate.thermostats_heating` → `climate-control`), this states where a category sits within ha's categories (`thermostat` → `climate.thermostats_heating`)
- external resource `category-ha` lives outside the tree, values are picked by id
- ha categories are listed in `ha-categories.json` (id → `name`, `description`, `icon`, `parent`), written by `schema/src/categorization/category-ha.ts` from `homeassistant/generated/integration_categories.json` of core
- categories that don't aid in classification (software and cloud services, see `schema/src/categorization/category-ha-filter.ts`) are left out, the same ones integration categorization ignores
- the export categorizes devices by their integration's ha categories through it, an ha category correlating with no or several categories resolves through its parent (`climate.thermostats_heating` → `thermostat`, `heater` → `climate` → `climate-control`)

## seeding

walking a repository from scratch through github's rest api, or the dcl ledger through an observer node, requires too many requests to do on demand. an index is therefore seeded offline, the sqlite database itself being the seed. both sources can be seeded into the same database.

tools are run through `./tool.sh <tool> [parameters...]`, which builds them first, relative paths resolving against the server directory. without parameters it lists the tools.

### github

```sh
INDEX_GITHUB_TOKEN='<token>' ./tool.sh index-seed-github \
  --database '<path>/index.db' \
  --owner '<owner>' \
  --repository '<repository>'
```

- optional: `--branch` (default `main`), `--interval` milliseconds between requests (default `1000`)
- requests are serialized and spaced out, rate limits are waited out (`x-ratelimit-reset`, `retry-after`, exponential backoff otherwise)
- rerunning against an existing database resumes from its latest indexed commit
- commits are applied at once at the end of a run, an interrupted run loses its progress

### git

as github, walking a clone on the filesystem through the `git` binary instead, commits carry no author

```sh
./tool.sh index-seed-git \
  --database '<path>/index.db' \
  --repository '<clone>'
```

- optional: `--branch` (default `main`)

### dcl

```sh
./tool.sh index-seed-dcl --database '<path>/index.db'
```

- optional: `--url` rest endpoint of a node (default public mainnet node `https://on.dcl.csa-iot.org`), `--interval` milliseconds between requests (default `500`)
- a full walk lists vendors, models and compliance, then fetches versions per model and each version individually, ~20k requests → hours
- the full walk isn't consistent to a single height, the script syncs a second time to pick up txs that landed during the walk
- rerunning against a seeded database only refetches entries touched by txs past its stored height
- the full walk is applied at once at the end of a run, an interrupted run loses its progress

### placing

- with the server stopped, place the database at `<DATABASE_DOMAIN_INDEX_PATH>/initial/db` before first start, the domain lays out `current -> initial` around it
- when `current` already points at a generation, replace the `db` within it instead, and remove stale `db-wal` / `db-shm`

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

- optional: `--index` index database, `--include-indexed` also exports what is indexed already
- devices present in the index (as read by `fromIndex`, i.e. carrying at least one trait with a well-formed definition) are left out, without an index nothing counts as indexed
- derived device ids are stable → used as device ids as is
- trait definitions and categories are seeded from `export/seed` (`traits/`, `entities/categories/`), traits present in `head_trait_definition` are left out
- seed files are `.json`, definitions `.jsonc`, exported verbatim

- trait ids are prefixed with `v1-` (e.g. `v1-name`, `v1-alias-of`), ids in this document omit it
- seed leaves out `references`, `requires-device`, `regions-available` and `regions-excluded` (see [open](#open))

| trait             | derived from                                                                                                                                                                                                                                                         | source         |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `name`            | `model`, `model_id` in brackets unless equal to `model` (trimmed, case-insensitive) and stripped from `model` when trailing it on a word boundary, devices without either are skipped                                                                                | `ha-telemetry` |
| `brand`           | `manufacturer`, uuid v5 of the trimmed, lower-cased name, indexed brands not identified that way aren't reused                                                                                                                                                       | link           |
| `duplicate-of`    | `derived_device_id_canonical`                                                                                                                                                                                                                                        | link           |
| `categories`      | `integration`: curated categories (`categorized-integrations.json`) if any, otherwise its `ha_categories_filtered` resolved through seed categories' `category-ha` (see [home assistant categories](#home-assistant-categories)), none when `categorizationExcluded` | links          |
| `power-source`    | `battery` sensor → `battery`, other sources aren't reported                                                                                                                                                                                                          | `inferred`     |
| `firmware-ota`    | `update` entity                                                                                                                                                                                                                                                      | `inferred`     |
| `connectivity`    | `integration`, only where its `ha_connectivity` (`categorized-integrations.json`) is a single transport with an option                                                                                                                                               | `inferred`     |
| `local-operation` | `integration`: `false` where its `ha_connectivity` includes `cloud` or its `ha_iot_class` is `cloud_push` / `cloud_polling`, `true` where `ha_connectivity` is otherwise non-empty, otherwise absent                                                                 | `inferred`     |

dcl models (`external_dcl_*`) matched by name add

| trait                       | derived from                                                  | source                                                |
| --------------------------- | ------------------------------------------------------------- | ----------------------------------------------------- |
| `connectivity`              | matter certified compliance transports, merged with the above | `inferred` if the integration contributed, else `csa` |
| `matter-certificate-id`     | latest certified matter certificate                           | `{"kind": "database", "value": "csa"}`                |
| `setup-requires-vendor-app` | `commissioning_custom_flow` is `2` (custom)                   | `{"kind": "database", "value": "csa"}`                |
| `user-manual-url`           | `user_manual_url`, when a `http(s)` url                       | `{"kind": "database", "value": "csa"}`                |
| `support-url`               | `support_url`, when a `http(s)` url                           | `{"kind": "database", "value": "csa"}`                |
| `product-url`               | `product_url`, when a `http(s)` url                           | `{"kind": "database", "value": "csa"}`                |

- devices of all integrations are matched, identifiers like vid / pid aren't reported by telemetry
- candidates are the models of the vids of the device's brand (`csa-vendor-ids`)
- keys are `model`, `model_id` and both combined against `product_name`, `product_label` and `part_number`, each normalized (nfkd, lower-cased, alphanumerics only) with leading vendor / manufacturer names stripped
- keys shorter than 3 characters, or 6 without a digit, are ignored, as are models named `test`
- a trait is only emitted when all matched models agree on it

brand `csa-vendor-ids` (picker, external resource `csa-vendor`, multiple)

- values are vids as numbers, there is no entity to link to
- curated values win, aliases inherit those of their `alias-of` target
- otherwise inferred by the normalized manufacturer (legal suffixes like `inc`, `gmbh` dropped) matching a dcl vendor name, emitted with source `inferred`

brand `landing-page-url` (text, `http(s)` url)

- `landing_page_url` the brand's vendors (`csa-vendor-ids`, curated or inferred) agree on, of those stating a `http(s)` url
- source `{"kind": "database", "value": "csa"}` of curated vendor ids, `inferred` of inferred ones

- brands are exported alongside with their `name`, those indexed already are left out (including their `name` as curated)
- seed categories are exported along with their `name` (`en`, source `community`), those present in `head_category` are left out
- devices link the seed category matching the category id, whether indexed or not
