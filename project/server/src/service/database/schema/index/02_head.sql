-- head tables are derived from history in their entirety, rebuilt as a whole
-- per kind, its entities, and their values in a table per trait type, values not of the type their definition states are left out
-- * text tables keep a rowid, primary key columns of strict tables can't hold the null language
-- * typed tables lack an index on `history_hash`, they are cleared before history is
-- * typed tables reference their entity deferred, as entities are those left with a value once typed tables are filled

create table head_brand (
    id text primary key not null
) strict, without rowid;

create table head_brand_text (
    id text not null references head_brand(id) deferrable initially deferred,
    trait text not null,
    -- null when the trait isn't translated, only text traits are
    language text,
    value text not null,
    -- commit of the change that last set the trait, i.e. history_change_entity(history_hash, entity_kind, entity_id, trait, language)
    history_hash text not null references history(hash)
) strict;

create unique index head_brand_text_unique_idx on head_brand_text(id, trait, ifnull(language, ''));
create index head_brand_text_trait_value_idx on head_brand_text(trait, value);

create table head_brand_toggle (
    id text not null references head_brand(id) deferrable initially deferred,
    trait text not null,
    value integer not null check (value in (0, 1)),
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_brand_toggle_trait_value_idx on head_brand_toggle(trait, value);

create table head_brand_number (
    id text not null references head_brand(id) deferrable initially deferred,
    trait text not null,
    value real not null,
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_brand_number_trait_value_idx on head_brand_number(trait, value);

create table head_brand_range (
    id text not null references head_brand(id) deferrable initially deferred,
    trait text not null,
    -- either side open when null
    min real,
    max real,
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_brand_range_trait_idx on head_brand_range(trait, min, max);

-- a row per value picked, as picked
create table head_brand_picker (
    id text not null references head_brand(id) deferrable initially deferred,
    trait text not null,
    -- order among values of `pattern.multiple`, -1 for a single value
    position integer not null,
    -- integer or text, e.g. ids of entities, options, vendors
    value any not null check (typeof(value) in ('integer', 'text')),
    history_hash text not null references history(hash),
    primary key (id, trait, position)
) strict, without rowid;

create index head_brand_picker_trait_value_idx on head_brand_picker(trait, value, id);

create table head_category (
    id text primary key not null
) strict, without rowid;

create table head_category_text (
    id text not null references head_category(id) deferrable initially deferred,
    trait text not null,
    -- null when the trait isn't translated, only text traits are
    language text,
    value text not null,
    -- commit of the change that last set the trait, i.e. history_change_entity(history_hash, entity_kind, entity_id, trait, language)
    history_hash text not null references history(hash)
) strict;

create unique index head_category_text_unique_idx on head_category_text(id, trait, ifnull(language, ''));
create index head_category_text_trait_value_idx on head_category_text(trait, value);

create table head_category_toggle (
    id text not null references head_category(id) deferrable initially deferred,
    trait text not null,
    value integer not null check (value in (0, 1)),
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_category_toggle_trait_value_idx on head_category_toggle(trait, value);

create table head_category_number (
    id text not null references head_category(id) deferrable initially deferred,
    trait text not null,
    value real not null,
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_category_number_trait_value_idx on head_category_number(trait, value);

create table head_category_range (
    id text not null references head_category(id) deferrable initially deferred,
    trait text not null,
    -- either side open when null
    min real,
    max real,
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_category_range_trait_idx on head_category_range(trait, min, max);

-- a row per value picked, as picked
create table head_category_picker (
    id text not null references head_category(id) deferrable initially deferred,
    trait text not null,
    -- order among values of `pattern.multiple`, -1 for a single value
    position integer not null,
    -- integer or text, e.g. ids of entities, options, vendors
    value any not null check (typeof(value) in ('integer', 'text')),
    history_hash text not null references history(hash),
    primary key (id, trait, position)
) strict, without rowid;

create index head_category_picker_trait_value_idx on head_category_picker(trait, value, id);

create table head_device (
    id text primary key not null
) strict, without rowid;

create table head_device_text (
    id text not null references head_device(id) deferrable initially deferred,
    trait text not null,
    -- null when the trait isn't translated, only text traits are
    language text,
    value text not null,
    -- commit of the change that last set the trait, i.e. history_change_entity(history_hash, entity_kind, entity_id, trait, language)
    history_hash text not null references history(hash)
) strict;

create unique index head_device_text_unique_idx on head_device_text(id, trait, ifnull(language, ''));
create index head_device_text_trait_value_idx on head_device_text(trait, value);

create table head_device_toggle (
    id text not null references head_device(id) deferrable initially deferred,
    trait text not null,
    value integer not null check (value in (0, 1)),
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_device_toggle_trait_value_idx on head_device_toggle(trait, value);

create table head_device_number (
    id text not null references head_device(id) deferrable initially deferred,
    trait text not null,
    value real not null,
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_device_number_trait_value_idx on head_device_number(trait, value);

create table head_device_range (
    id text not null references head_device(id) deferrable initially deferred,
    trait text not null,
    -- either side open when null
    min real,
    max real,
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_device_range_trait_idx on head_device_range(trait, min, max);

-- a row per value picked, as picked
create table head_device_picker (
    id text not null references head_device(id) deferrable initially deferred,
    trait text not null,
    -- order among values of `pattern.multiple`, -1 for a single value
    position integer not null,
    -- integer or text, e.g. ids of entities, options, vendors
    value any not null check (typeof(value) in ('integer', 'text')),
    history_hash text not null references history(hash),
    primary key (id, trait, position)
) strict, without rowid;

create index head_device_picker_trait_value_idx on head_device_picker(trait, value, id);

create table head_trait_definition (
    entity_kind text not null,
    trait text not null,
    -- jsonc, trait definition as authored
    value text not null,
    -- commit of the change that last set the definition, i.e. history_change_trait_definition(history_hash, entity_kind, trait)
    history_hash text not null references history(hash)
) strict;

create unique index head_trait_definition_unique_idx on head_trait_definition(entity_kind, trait);
create index head_trait_definition_history_hash_idx on head_trait_definition(history_hash);

create table head_trait_translation (
    entity_kind text not null,
    trait text not null,
    -- bcp 47 tag
    language text not null,
    -- json, translated strings
    value text not null,
    -- commit of the change that last set the strings, i.e. history_change_trait_translation(history_hash, entity_kind, trait, language)
    history_hash text not null references history(hash)
) strict;

create unique index head_trait_translation_unique_idx on head_trait_translation(entity_kind, trait, language);
create index head_trait_translation_history_hash_idx on head_trait_translation(history_hash);

-- lower-cased values of text traits of entities of every kind, searched for substrings, rebuilt along with head tables
-- trigram tokenized, so that substrings of at least three characters are matched through the index
create virtual table head_text using fts5(
    entity_kind unindexed,
    id unindexed,
    trait unindexed,
    language unindexed,
    value,
    tokenize = 'trigram case_sensitive 1'
);
