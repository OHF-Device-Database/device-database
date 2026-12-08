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
