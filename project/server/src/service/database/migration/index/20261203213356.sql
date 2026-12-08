-- head tables laid out per trait type, see `02_head.sql`, rebuilt from history along with the head
drop table head_brand;
drop table head_category;
drop table head_device;

-- trait ahead of entity, so that head tables are rebuilt from changes of traits of a type
drop index history_change_entity_entity_idx;
create index history_change_entity_entity_idx on history_change_entity(entity_kind, trait, entity_id, language);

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

-- traits of entities of every kind, values as json
-- a branch per kind and type, so that those filtered by kind skip the others
create view head_entity as
select
    'brand' entity_kind,
    id,
    trait,
    language,
    json_quote(value) value,
    history_hash
from
    head_brand_text
union all
select
    'brand',
    id,
    trait,
    null,
    iif(value, 'true', 'false'),
    history_hash
from
    head_brand_toggle
union all
select
    'brand',
    id,
    trait,
    null,
    json_quote(value),
    history_hash
from
    head_brand_number
union all
select
    'brand',
    id,
    trait,
    null,
    -- open sides left out
    json_patch('{}', json_object('min', min, 'max', max)),
    history_hash
from
    head_brand_range
union all
select
    'brand',
    id,
    trait,
    null,
    -- bare columns of the row with the least position, the only one of a single value
    iif(min(position) < 0, json_quote(value), json_group_array(value order by position)),
    history_hash
from
    head_brand_picker
group by
    id,
    trait
union all
select
    'device',
    id,
    trait,
    language,
    json_quote(value),
    history_hash
from
    head_device_text
union all
select
    'device',
    id,
    trait,
    null,
    iif(value, 'true', 'false'),
    history_hash
from
    head_device_toggle
union all
select
    'device',
    id,
    trait,
    null,
    json_quote(value),
    history_hash
from
    head_device_number
union all
select
    'device',
    id,
    trait,
    null,
    -- open sides left out
    json_patch('{}', json_object('min', min, 'max', max)),
    history_hash
from
    head_device_range
union all
select
    'device',
    id,
    trait,
    null,
    -- bare columns of the row with the least position, the only one of a single value
    iif(min(position) < 0, json_quote(value), json_group_array(value order by position)),
    history_hash
from
    head_device_picker
group by
    id,
    trait
union all
select
    'category',
    id,
    trait,
    language,
    json_quote(value),
    history_hash
from
    head_category_text
union all
select
    'category',
    id,
    trait,
    null,
    iif(value, 'true', 'false'),
    history_hash
from
    head_category_toggle
union all
select
    'category',
    id,
    trait,
    null,
    json_quote(value),
    history_hash
from
    head_category_number
union all
select
    'category',
    id,
    trait,
    null,
    -- open sides left out
    json_patch('{}', json_object('min', min, 'max', max)),
    history_hash
from
    head_category_range
union all
select
    'category',
    id,
    trait,
    null,
    -- bare columns of the row with the least position, the only one of a single value
    iif(min(position) < 0, json_quote(value), json_group_array(value order by position)),
    history_hash
from
    head_category_picker
group by
    id,
    trait;

-- ancestors of categories through `v1-parent`, a category itself included
create view head_category_lineage as
with recursive lineage(id, ancestor) as (
    select
        id,
        id
    from
        head_category
    union
    select
        l.id,
        p.value
    from
        lineage l join head_category_picker p on (
            p.id = l.ancestor and
            p.trait = 'v1-parent'
        )
)
select
    id,
    ancestor
from
    lineage;
