-- name: GetHeadLatest :many
-- column: value text not null
-- column: type text
-- latest values of entities as json, along with the type of their trait, removed ones and those of traits lacking a definition left out
-- driven from definitions inserted before, so that those filtering by kind and type only read changes of traits of the type (through `history_change_entity_entity_idx`)
select
    d.entity_kind,
    hc.entity_id id,
    hc.trait,
    hc.language,
    -- arrow operator retains json representation (e.g. strings stay quoted)
    hc.change -> '$.value' value,
    hc.history_hash,
    d.value ->> '$.type' type
from
    head_trait_definition d cross join history_change_entity hc on (
        hc.entity_kind = d.entity_kind and
        hc.trait = d.trait
    ) cross join history h on (
        h.hash = hc.history_hash
    )
where
    json_valid(d.value, 2) and
    hc.change ->> '$.kind' != 'removed' and
    not exists (
        select
            1
        from
            history_change_entity n join history hn on (
                hn.hash = n.history_hash
            )
        where
            n.entity_kind = hc.entity_kind and
            n.trait = hc.trait and
            n.entity_id = hc.entity_id and
            n.language is hc.language and
            hn.sequence > h.sequence
    );

-- name: InsertHeadBrandText :exec
-- include: GetHeadLatest as latest
insert into head_brand_text (
    id,
    trait,
    language,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    l.language,
    l.value ->> '$',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'brand' and
    l.type = 'text' and
    json_type(l.value) = 'text';

-- name: InsertHeadBrandToggle :exec
-- include: GetHeadLatest as latest
insert into head_brand_toggle (
    id,
    trait,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    l.value ->> '$',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'brand' and
    l.type = 'toggle' and
    l.language is null and
    json_type(l.value) in ('true', 'false');

-- name: InsertHeadBrandNumber :exec
-- include: GetHeadLatest as latest
insert into head_brand_number (
    id,
    trait,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    l.value ->> '$',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'brand' and
    l.type = 'number' and
    l.language is null and
    json_type(l.value) in ('integer', 'real');

-- name: InsertHeadBrandRange :exec
-- include: GetHeadLatest as latest
insert into head_brand_range (
    id,
    trait,
    min,
    max,
    history_hash
)
select
    l.id,
    l.trait,
    l.value ->> '$.min',
    l.value ->> '$.max',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'brand' and
    l.type = 'range' and
    l.language is null and
    json_type(l.value) = 'object' and
    ifnull(json_type(l.value, '$.min'), 'null') in ('integer', 'real', 'null') and
    ifnull(json_type(l.value, '$.max'), 'null') in ('integer', 'real', 'null');

-- name: InsertHeadBrandPicker :exec
-- a row per value picked, of single values at position -1
-- include: GetHeadLatest as latest
insert into head_brand_picker (
    id,
    trait,
    position,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    ifnull(v.key, -1),
    v.value,
    l.history_hash
from
    latest l join json_each(l.value) v
where
    l.entity_kind = 'brand' and
    l.type = 'picker' and
    l.language is null and
    v.type in ('integer', 'text');

-- name: InsertHeadBrand :exec
-- entities left with a value, from typed tables inserted before
insert into head_brand (
    id
)
select
    id
from
    head_brand_text
union
select
    id
from
    head_brand_toggle
union
select
    id
from
    head_brand_number
union
select
    id
from
    head_brand_range
union
select
    id
from
    head_brand_picker;

-- name: InsertHeadCategoryText :exec
-- include: GetHeadLatest as latest
insert into head_category_text (
    id,
    trait,
    language,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    l.language,
    l.value ->> '$',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'category' and
    l.type = 'text' and
    json_type(l.value) = 'text';

-- name: InsertHeadCategoryToggle :exec
-- include: GetHeadLatest as latest
insert into head_category_toggle (
    id,
    trait,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    l.value ->> '$',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'category' and
    l.type = 'toggle' and
    l.language is null and
    json_type(l.value) in ('true', 'false');

-- name: InsertHeadCategoryNumber :exec
-- include: GetHeadLatest as latest
insert into head_category_number (
    id,
    trait,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    l.value ->> '$',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'category' and
    l.type = 'number' and
    l.language is null and
    json_type(l.value) in ('integer', 'real');

-- name: InsertHeadCategoryRange :exec
-- include: GetHeadLatest as latest
insert into head_category_range (
    id,
    trait,
    min,
    max,
    history_hash
)
select
    l.id,
    l.trait,
    l.value ->> '$.min',
    l.value ->> '$.max',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'category' and
    l.type = 'range' and
    l.language is null and
    json_type(l.value) = 'object' and
    ifnull(json_type(l.value, '$.min'), 'null') in ('integer', 'real', 'null') and
    ifnull(json_type(l.value, '$.max'), 'null') in ('integer', 'real', 'null');

-- name: InsertHeadCategoryPicker :exec
-- a row per value picked, of single values at position -1
-- include: GetHeadLatest as latest
insert into head_category_picker (
    id,
    trait,
    position,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    ifnull(v.key, -1),
    v.value,
    l.history_hash
from
    latest l join json_each(l.value) v
where
    l.entity_kind = 'category' and
    l.type = 'picker' and
    l.language is null and
    v.type in ('integer', 'text');

-- name: InsertHeadCategory :exec
-- entities left with a value, from typed tables inserted before
insert into head_category (
    id
)
select
    id
from
    head_category_text
union
select
    id
from
    head_category_toggle
union
select
    id
from
    head_category_number
union
select
    id
from
    head_category_range
union
select
    id
from
    head_category_picker;

-- name: InsertHeadDeviceText :exec
-- include: GetHeadLatest as latest
insert into head_device_text (
    id,
    trait,
    language,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    l.language,
    l.value ->> '$',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'device' and
    l.type = 'text' and
    json_type(l.value) = 'text';

-- name: InsertHeadDeviceToggle :exec
-- include: GetHeadLatest as latest
insert into head_device_toggle (
    id,
    trait,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    l.value ->> '$',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'device' and
    l.type = 'toggle' and
    l.language is null and
    json_type(l.value) in ('true', 'false');

-- name: InsertHeadDeviceNumber :exec
-- include: GetHeadLatest as latest
insert into head_device_number (
    id,
    trait,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    l.value ->> '$',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'device' and
    l.type = 'number' and
    l.language is null and
    json_type(l.value) in ('integer', 'real');

-- name: InsertHeadDeviceRange :exec
-- include: GetHeadLatest as latest
insert into head_device_range (
    id,
    trait,
    min,
    max,
    history_hash
)
select
    l.id,
    l.trait,
    l.value ->> '$.min',
    l.value ->> '$.max',
    l.history_hash
from
    latest l
where
    l.entity_kind = 'device' and
    l.type = 'range' and
    l.language is null and
    json_type(l.value) = 'object' and
    ifnull(json_type(l.value, '$.min'), 'null') in ('integer', 'real', 'null') and
    ifnull(json_type(l.value, '$.max'), 'null') in ('integer', 'real', 'null');

-- name: InsertHeadDevicePicker :exec
-- a row per value picked, of single values at position -1
-- include: GetHeadLatest as latest
insert into head_device_picker (
    id,
    trait,
    position,
    value,
    history_hash
)
select
    l.id,
    l.trait,
    ifnull(v.key, -1),
    v.value,
    l.history_hash
from
    latest l join json_each(l.value) v
where
    l.entity_kind = 'device' and
    l.type = 'picker' and
    l.language is null and
    v.type in ('integer', 'text');

-- name: InsertHeadDevice :exec
-- entities left with a value, from typed tables inserted before
insert into head_device (
    id
)
select
    id
from
    head_device_text
union
select
    id
from
    head_device_toggle
union
select
    id
from
    head_device_number
union
select
    id
from
    head_device_range
union
select
    id
from
    head_device_picker;

-- name: InsertHeadTraitDefinition :exec
insert into head_trait_definition (
    entity_kind,
    trait,
    value,
    history_hash
)
select
    entity_kind,
    trait,
    value,
    history_hash
from (
    select
        ht.entity_kind,
        ht.trait,
        ht.change ->> '$.kind' kind,
        -- unquoted, jsonc text
        ht.change ->> '$.value' value,
        ht.history_hash,
        row_number() over (
            partition by ht.entity_kind, ht.trait
            order by h.sequence desc
        ) recency
    from
        history_change_trait_definition ht join history h on (
            ht.history_hash = h.hash
        )
)
where
    recency = 1 and
    kind != 'removed';

-- name: InsertHeadTraitTranslation :exec
insert into head_trait_translation (
    entity_kind,
    trait,
    language,
    value,
    history_hash
)
select
    entity_kind,
    trait,
    language,
    value,
    history_hash
from (
    select
        ht.entity_kind,
        ht.trait,
        ht.language,
        ht.change ->> '$.kind' kind,
        ht.change -> '$.value' value,
        ht.history_hash,
        row_number() over (
            partition by ht.entity_kind, ht.trait, ht.language
            order by h.sequence desc
        ) recency
    from
        history_change_trait_translation ht join history h on (
            ht.history_hash = h.hash
        )
)
where
    recency = 1 and
    kind != 'removed';

-- name: InsertHeadText :exec
-- lower-cased as search terms are, text traits of entities of every kind, from head tables inserted before
insert into head_text (
    entity_kind,
    id,
    trait,
    language,
    value
)
select
    'brand',
    id,
    trait,
    language,
    std_lower(value)
from
    head_brand_text
union all
select
    'category',
    id,
    trait,
    language,
    std_lower(value)
from
    head_category_text
union all
select
    'device',
    id,
    trait,
    language,
    std_lower(value)
from
    head_device_text;
