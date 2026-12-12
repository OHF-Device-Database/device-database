create table history (
    hash text primary key not null,
    sequence integer not null unique,
    created_at integer not null
) strict, without rowid;

create table history_change_entity (
    id text primary key not null,
    history_hash text not null references history(hash) on delete cascade,
    entity_kind text not null check (entity_kind in ('brand', 'device', 'category')),
    entity_id text not null,
    trait text not null,
    language text,
    change text not null check (json_valid(change)),
    author text check (author is null or json_valid(author)),
    source text not null check (json_valid(source))
) strict, without rowid;

create unique index history_change_entity_unique_idx on history_change_entity(
    history_hash,
    entity_kind,
    entity_id,
    trait,
    ifnull(language, '')
);

create index history_change_entity_entity_idx on history_change_entity(entity_kind, trait, entity_id, language);
create index history_change_entity_kind_idx on history_change_entity(change ->> '$.kind');
create index history_change_entity_author_idx on history_change_entity(
    author ->> '$.kind',
    author ->> '$.id'
);

create table history_change_trait_definition (
    id text primary key not null,
    history_hash text not null references history(hash) on delete cascade,
    entity_kind text not null check (entity_kind in ('brand', 'device', 'category')),
    trait text not null,
    change text not null check (
        json_valid(change) and
        (change ->> '$.kind' = 'removed' or json_valid(change ->> '$.value', 2))
    ),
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

create table history_change_trait_translation (
    id text primary key not null,
    history_hash text not null references history(hash) on delete cascade,
    entity_kind text not null check (entity_kind in ('brand', 'device', 'category')),
    trait text not null,
    language text not null,
    change text not null check (json_valid(change)),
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

create table head_brand (
    id text primary key not null
) strict, without rowid;

create table head_brand_text (
    id text not null references head_brand(id) deferrable initially deferred,
    trait text not null,
    language text,
    value text not null,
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
    min real,
    max real,
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_brand_range_trait_idx on head_brand_range(trait, min, max);

create table head_brand_picker (
    id text not null references head_brand(id) deferrable initially deferred,
    trait text not null,
    position integer not null,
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
    language text,
    value text not null,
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
    min real,
    max real,
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_category_range_trait_idx on head_category_range(trait, min, max);

create table head_category_picker (
    id text not null references head_category(id) deferrable initially deferred,
    trait text not null,
    position integer not null,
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
    language text,
    value text not null,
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
    min real,
    max real,
    history_hash text not null references history(hash),
    primary key (id, trait)
) strict, without rowid;

create index head_device_range_trait_idx on head_device_range(trait, min, max);

create table head_device_picker (
    id text not null references head_device(id) deferrable initially deferred,
    trait text not null,
    position integer not null,
    value any not null check (typeof(value) in ('integer', 'text')),
    history_hash text not null references history(hash),
    primary key (id, trait, position)
) strict, without rowid;

create index head_device_picker_trait_value_idx on head_device_picker(trait, value, id);

create table head_trait_definition (
    entity_kind text not null,
    trait text not null,
    value text not null,
    history_hash text not null references history(hash)
) strict;

create unique index head_trait_definition_unique_idx on head_trait_definition(entity_kind, trait);
create index head_trait_definition_history_hash_idx on head_trait_definition(history_hash);

create table head_trait_translation (
    entity_kind text not null,
    trait text not null,
    language text not null,
    value text not null,
    history_hash text not null references history(hash)
) strict;

create unique index head_trait_translation_unique_idx on head_trait_translation(entity_kind, trait, language);
create index head_trait_translation_history_hash_idx on head_trait_translation(history_hash);

create virtual table head_text using fts5(
    entity_kind unindexed,
    id unindexed,
    trait unindexed,
    language unindexed,
    value,
    tokenize = 'trigram case_sensitive 1'
);

create table external_dcl_vendor (
    vid integer primary key not null,
    name text,
    company_legal_name text,
    company_preferred_name text,
    landing_page_url text
) strict;

create table external_dcl_model (
    vid integer not null,
    pid integer not null,
    device_type_id integer,
    product_name text,
    product_label text,
    part_number text,
    commissioning_custom_flow integer,
    commissioning_custom_flow_url text,
    commissioning_mode_initial_steps_hint integer,
    commissioning_mode_initial_steps_instruction text,
    commissioning_mode_secondary_steps_hint integer,
    commissioning_mode_secondary_steps_instruction text,
    user_manual_url text,
    support_url text,
    product_url text,
    lsf_url text,
    lsf_revision integer,
    enhanced_setup_flow_options integer,
    enhanced_setup_flow_tc_url text,
    enhanced_setup_flow_tc_revision integer,
    enhanced_setup_flow_tc_digest text,
    enhanced_setup_flow_tc_file_size integer,
    maintenance_url text,
    discovery_capabilities_bitmask integer,
    commissioning_fallback_url text,
    icd_user_active_mode_trigger_hint integer,
    icd_user_active_mode_trigger_instruction text,
    factory_reset_steps_hint integer,
    factory_reset_steps_instruction text,
    primary key (vid, pid)
) strict, without rowid;

create index external_dcl_model_device_type_idx on external_dcl_model(device_type_id);

create table external_dcl_model_version (
    vid integer not null,
    pid integer not null,
    software_version integer not null,
    software_version_string text,
    cd_version_number integer,
    firmware_information text,
    software_version_valid integer,
    ota_url text,
    ota_file_size integer,
    ota_checksum text,
    ota_checksum_type integer,
    min_applicable_software_version integer,
    max_applicable_software_version integer,
    release_notes_url text,
    specification_version integer,
    primary key (vid, pid, software_version)
) strict, without rowid;

create table external_dcl_compliance (
    vid integer not null,
    pid integer not null,
    software_version integer not null,
    certification_type text not null,
    software_version_string text,
    cd_version_number integer,
    certification_status integer,
    date text,
    reason text,
    history text check (history is null or json_valid(history)),
    cd_certificate_id text,
    certification_route text,
    program_type text,
    program_type_version text,
    compliant_platform_used text,
    compliant_platform_version text,
    transport text,
    family_id text,
    supported_clusters text,
    os_version text,
    parent_child text,
    certification_id_of_software_component text,
    specification_version integer,
    primary key (vid, pid, software_version, certification_type)
) strict, without rowid;

create index external_dcl_compliance_cd_certificate_id_idx on external_dcl_compliance(cd_certificate_id);

create table external_dcl_sync (
    id integer primary key not null check (id = 1),
    height integer not null,
    synced_at integer not null
) strict;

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
    iif(min(position) < 0, json_quote(value), json_group_array(value order by position)),
    history_hash
from
    head_category_picker
group by
    id,
    trait;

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
