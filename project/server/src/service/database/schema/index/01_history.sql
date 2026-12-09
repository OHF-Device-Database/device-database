create table history (
    hash text primary key not null,
    -- position along the first-parent chain, commit timestamps don't order reliably
    sequence integer not null unique,
    created_at integer not null
) strict, without rowid;

create table history_change_entity (
    -- synthetic identifier
    id text primary key not null,
    history_hash text not null references history(hash) on delete cascade,
    entity_kind text not null check (entity_kind in ('brand', 'device', 'category')),
    entity_id text not null,
    trait text not null,
    -- bcp 47 tag, null when not translated
    language text,
    -- {"kind": "removed"}, {"kind": "added", "value": <...>}, {"kind": "modified", "value": <...>}
    change text not null check (json_valid(change)),
    -- {"kind": "github", "id": <...>}
    author text check (author is null or json_valid(author)),
    -- {"kind": "database", "value": "csa"}, {"kind": "ha-telemetry"}, {"kind": "inferred"}, {"kind": "community", "url"?: <...>}
    source text not null check (json_valid(source))
) strict, without rowid;

-- unique constraints treat nulls as distinct
create unique index history_change_entity_unique_idx on history_change_entity(
    history_hash,
    entity_kind,
    entity_id,
    trait,
    ifnull(language, '')
);
-- trait ahead of entity, so that head tables are rebuilt from changes of traits of a type
create index history_change_entity_entity_idx on history_change_entity(entity_kind, trait, entity_id, language);
create index history_change_entity_kind_idx on history_change_entity(change ->> '$.kind');
create index history_change_entity_author_idx on history_change_entity(
    author ->> '$.kind',
    author ->> '$.id'
);

-- contents of `traits/<entity>/<trait>/definition.jsonc`, determines how values of a trait are laid out in entities
create table history_change_trait_definition (
    -- synthetic identifier
    id text primary key not null,
    history_hash text not null references history(hash) on delete cascade,
    entity_kind text not null check (entity_kind in ('brand', 'device', 'category')),
    trait text not null,
    -- {"kind": "removed"}, {"kind": "added", "value": "<jsonc>"}, {"kind": "modified", "value": "<jsonc>"}, file as authored with comments and formatting retained
    -- to preserve comments in definitions, change value is stored as string, instead of parsed object
    -- `json_valid` has a json5 validation mode, which is a superset of jsonc → use to validate
    change text not null check (
        json_valid(change) and
        (change ->> '$.kind' = 'removed' or json_valid(change ->> '$.value', 2))
    ),
    -- {"kind": "github", "id": <...>}
    author text check (author is null or json_valid(author))
) strict, without rowid;

create unique index history_change_trait_definition_unique_idx on history_change_trait_definition(
    history_hash,
    entity_kind,
    trait
);
create index history_change_trait_definition_entity_idx on history_change_trait_definition(entity_kind, trait);
create index history_change_trait_definition_kind_idx on history_change_trait_definition(change ->> '$.kind');
create index history_change_trait_definition_author_idx on history_change_trait_definition(
    author ->> '$.kind',
    author ->> '$.id'
);

-- contents of `traits/<entity>/<trait>/translations/<code>.json`
create table history_change_trait_translation (
    -- synthetic identifier
    id text primary key not null,
    history_hash text not null references history(hash) on delete cascade,
    entity_kind text not null check (entity_kind in ('brand', 'device', 'category')),
    trait text not null,
    -- bcp 47 tag
    language text not null,
    -- {"kind": "removed"}, {"kind": "added", "value": <...>}, {"kind": "modified", "value": <...>}
    change text not null check (json_valid(change)),
    -- {"kind": "github", "id": <...>}
    author text check (author is null or json_valid(author))
) strict, without rowid;

create unique index history_change_trait_translation_unique_idx on history_change_trait_translation(
    history_hash,
    entity_kind,
    trait,
    language
);
create index history_change_trait_translation_entity_idx on history_change_trait_translation(entity_kind, trait, language);
create index history_change_trait_translation_kind_idx on history_change_trait_translation(change ->> '$.kind');
create index history_change_trait_translation_author_idx on history_change_trait_translation(
    author ->> '$.kind',
    author ->> '$.id'
);
