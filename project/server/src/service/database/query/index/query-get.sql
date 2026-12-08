-- name: GetQueryTraitDefinitions :many
-- column: type text not null
-- column: encoding text not null
-- column: multiple integer not null
-- column: unit text
-- column: pattern text
-- column: resource_type text
-- column: resource_id text
select
    entity_kind,
    trait,
    value ->> '$.type' type,
    case
        when value ->> '$.type' = 'picker' and value ->> '$.resource.type' = 'internal' then 'link'
        when value ->> '$.translated' then 'multilingual-value'
        else 'value'
    end encoding,
    ifnull(value ->> '$.pattern.multiple', 0) multiple,
    value ->> '$.unit' unit,
    json(value -> '$.pattern') pattern,
    value ->> '$.resource.type' resource_type,
    value ->> '$.resource.id' resource_id,
    history_hash
from
    head_trait_definition
where
    json_valid(value, 2) and
    value ->> '$.type' in ('number', 'range', 'text', 'toggle', 'picker') and
    (@kind is null or entity_kind = @kind) and
    (@trait is null or trait = @trait)
order by
    entity_kind,
    trait;

-- name: GetQueryTraitDefinitionsPaged :many
-- column: type text not null
-- column: encoding text not null
-- column: multiple integer not null
-- column: unit text
-- column: pattern text
-- column: resource_type text
-- column: resource_id text
-- page of `GetQueryTraitDefinitions` at @offset of @limit
-- include: GetQueryTraitDefinitions as definitions
select
    *
from
    definitions
order by
    entity_kind,
    trait
limit
    @limit
offset
    @offset;

-- name: GetQueryTraitTranslations :many
-- column: label text not null
-- column: description text not null
-- column: placeholder text
-- column: options text
-- translations of definitions of a kind (any when `null`), of a trait (any when `null`)
select
    entity_kind,
    trait,
    language,
    value ->> '$.label' label,
    value ->> '$.placeholder' placeholder,
    ifnull(value ->> '$.description', '') description,
    json(value -> '$.options') options
from
    head_trait_translation
where
    json_valid(value) and
    json_type(value, '$.label') = 'text' and
    (@kind is null or entity_kind = @kind) and
    (@trait is null or trait = @trait);

-- name: GetQueryFilters :many
-- column: trait text not null
-- column: operator text not null
-- column: value_integer integer
-- column: min real
-- column: max real
-- column: kind text
-- `@filters` → `{ trait, operator, value, min, max }`
-- `value_integer` being `value` as integer when it's the canonical text of one, as pickers hold integers as such (e.g. vendor ids)
select
    json_array(f.value ->> '$.trait', f.value ->> '$.operator') grp,
    f.value ->> '$.trait' trait,
    f.value ->> '$.operator' operator,
    f.value ->> '$.value' value,
    iif(
        cast(cast(f.value ->> '$.value' as integer) as text) = f.value ->> '$.value',
        cast(f.value ->> '$.value' as integer),
        null
    ) value_integer,
    f.value ->> '$.min' min,
    f.value ->> '$.max' max,
    null kind
from
    json_each(@filters) f
union all
-- also consider category descendants
select
    json_array(f.value ->> '$.trait', f.value ->> '$.operator'),
    f.value ->> '$.trait',
    f.value ->> '$.operator',
    l.id,
    null,
    null,
    null,
    d.entity_kind
from
    json_each(@filters) f join head_trait_definition d on (
        d.trait = f.value ->> '$.trait' and
        json_valid(d.value, 2) and
        d.value ->> '$.resource.id' = 'entity-category'
    ) join head_category_lineage l on (
        l.ancestor = f.value ->> '$.value' and
        l.id != f.value ->> '$.value'
    )
where
    f.value ->> '$.operator' = 'eq-picker';

-- name: GetQueryNamed :many
-- column: term text not null
-- column: entity_kind text not null
-- column: id text not null
-- entities whose `v1-name` contains a term (@terms being a json array of lower-cased tokens), per term
-- terms of at least three characters looked up through `head_text`, shorter ones its trigrams can't match by scanning names
select
    t.value term,
    s.entity_kind,
    s.id
from
    json_each(@terms) t join head_text s on (
        s.head_text match '"' || replace(t.value, '"', '""') || '"'
    )
where
    length(t.value) >= 3 and
    s.trait = 'v1-name'
union
select
    t.value,
    s.entity_kind,
    s.id
from
    json_each(@terms) t join head_text s on (
        instr(s.value, t.value) > 0
    )
where
    length(t.value) < 3 and
    s.trait = 'v1-name';

-- name: GetQueryEntityCandidates :many
-- entities served by the api, devices lacking a name or a present brand aren't
-- a branch per kind over its own table, those filtered by kind (`entity_kind = <literal, parameter or outer column>`) skipping the others at runtime
-- * the filter is pushed into each branch, where it compares the branch's literal kind, so that it's checked once before its loop rather than per row
-- * plans still list every branch, as it's only known when run which ones are skipped
-- * pushing down requires branches without window functions or `limit`, and not to be the right side of a left join
select
    'brand' entity_kind,
    id
from
    head_brand
union all
select
    'device',
    e.id
from
    head_device e
where
    exists (
        select
            1
        from
            head_device_text n
        where
            n.id = e.id and
            n.trait = 'v1-name' and
            n.language is null
    ) and
    exists (
        select
            1
        from
            head_device_picker b join head_brand p on (
                p.id = b.value
            )
        where
            b.id = e.id and
            b.trait = 'v1-brand'
    )
union all
select
    'category',
    id
from
    head_category;

-- name: GetQueryEntityCandidatesSorted :many
-- column: sort text not null
-- `GetQueryEntityCandidates`, `sort` being the lower-cased `en` name, any other when absent, the id when unnamed
-- apart from `GetQueryEntityCandidates`, as columns of a compound select are computed even when unused
-- include: GetQueryEntityCandidates as candidates
select
    s.entity_kind,
    s.id,
    case s.entity_kind
        when 'brand' then std_lower(coalesce(
            (
                select
                    n.value
                from
                    head_brand_text n
                where
                    n.id = s.id and
                    n.trait = 'v1-name'
                order by
                    ifnull(n.language, 'en') != 'en',
                    n.language
                limit 1
            ),
            s.id
        ))
        when 'device' then std_lower(coalesce(
            (
                select
                    n.value
                from
                    head_device_text n
                where
                    n.id = s.id and
                    n.trait = 'v1-name'
                order by
                    ifnull(n.language, 'en') != 'en',
                    n.language
                limit 1
            ),
            s.id
        ))
        else std_lower(coalesce(
            (
                select
                    n.value
                from
                    head_category_text n
                where
                    n.id = s.id and
                    n.trait = 'v1-name'
                order by
                    ifnull(n.language, 'en') != 'en',
                    n.language
                limit 1
            ),
            s.id
        ))
    end sort
from
    candidates s;

-- name: GetQueryDevices :many
-- column: sort text not null
-- served devices (see `GetQueryEntityCandidates`), devices that are a duplicate (`v1-duplicate-of`) excluded
-- * @terms: json array of lower-cased tokens, each to be contained in names of the device or its brand (see `GetQueryNamed`)
-- * @filters: see `GetQueryFilters`, those of the same trait and operator match any, others match all
-- filters are matched from the traits they name, once each, rather than per device
-- include: GetQueryEntityCandidatesSorted as candidates
-- include: GetQueryFilters as criteria materialized
-- include: GetQueryNamed as named materialized
with hit(grp, id) as (
    -- pickers by value, integers by their canonical text
    select
        c.grp,
        h.id
    from
        criteria c join head_device_picker h on (
            h.trait = c.trait and
            h.value in (c.value, c.value_integer)
        )
    where
        c.operator = 'eq-picker' and
        (c.kind is null or c.kind = 'device')
    union all
    select
        c.grp,
        h.id
    from
        criteria c join head_device_toggle h on (
            h.trait = c.trait and
            h.value = c.value
        )
    where
        c.operator = 'eq-toggle'
    union all
    select
        c.grp,
        h.id
    from
        criteria c join head_device_number h on (
            h.trait = c.trait
        )
    where
        typeof(c.value) in ('integer', 'real') and
        case c.operator
            when 'eq-number' then h.value = c.value
            when 'min' then h.value >= c.value
            when 'max' then h.value <= c.value
            else 0
        end
    union all
    -- a range lies within bounds as a whole, covers what's within its bounds, either side open when absent
    select
        c.grp,
        h.id
    from
        criteria c join head_device_range h on (
            h.trait = c.trait
        )
    where
        case c.operator
            when 'min' then typeof(c.value) in ('integer', 'real') and h.min >= c.value
            when 'max' then typeof(c.value) in ('integer', 'real') and h.max <= c.value
            when 'covers' then
                (h.min is null or c.min is null or h.min <= c.min) and
                (h.max is null or c.max is null or h.max >= c.max)
            else 0
        end
    union all
    select
        c.grp,
        h.id
    from
        criteria c join head_device_text h on (
            h.trait = c.trait
        )
    where
        c.operator = 'eq-text' and
        typeof(c.value) = 'text' and
        std_lower(h.value) = std_lower(c.value)
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_device_text h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_device_toggle h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_device_number h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_device_range h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_device_picker h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
), termed(id) as materialized (
    -- names of devices, or of their brands
    select
        id
    from (
        select
            n.term,
            n.id
        from
            named n
        where
            n.entity_kind = 'device'
        union
        select
            n.term,
            b.id
        from
            named n join head_device_picker b on (
                b.trait = 'v1-brand' and
                b.value = n.id
            )
        where
            n.entity_kind = 'brand'
    )
    group by
        id
    having
        count(distinct term) = (
            select
                count(distinct value)
            from
                json_each(@terms)
        )
), filtered(id) as materialized (
    select
        id
    from
        hit
    group by
        id
    having
        count(distinct grp) = (
            select
                count(distinct grp)
            from
                criteria
        )
)
select
    e.id,
    e.sort
from
    candidates e
where
    e.entity_kind = 'device' and
    not exists (
        select
            1
        from
            head_device_picker x
        where
            x.id = e.id and
            x.trait = 'v1-duplicate-of'
    ) and
    (
        not exists (
            select
                1
            from
                json_each(@terms)
        ) or
        e.id in (
            select
                id
            from
                termed
        )
    ) and
    (
        not exists (
            select
                1
            from
                criteria
        ) or
        e.id in (
            select
                id
            from
                filtered
        )
    );

-- name: GetQueryDevicesPaged :many
-- page of `GetQueryDevices` at @offset of @limit, by their count in derived first (as their options are, see `GetQueryTraitOptionsPaged`), then by name
-- include: GetQueryDevices as matching
select
    m.id
from
    matching m
order by
    (
        select
            dd.count
        from
            derived_device dd
        where
            dd.id = m.id
    ) desc nulls last,
    m.sort,
    m.id
limit
    @limit
offset
    @offset;

-- name: GetQueryBrands :many
-- column: sort text not null
-- brands (see `GetQueryEntityCandidates`)
-- * @terms: json array of lower-cased tokens, each to be contained in names
-- * @filters: see `GetQueryFilters`, those of the same trait and operator match any, others match all
-- filters are matched from the traits they name, once each, rather than per brand
-- include: GetQueryEntityCandidatesSorted as candidates
-- include: GetQueryFilters as criteria materialized
-- include: GetQueryNamed as named materialized
with hit(grp, id) as (
    -- pickers by value, integers by their canonical text
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_picker h on (
            h.trait = c.trait and
            h.value in (c.value, c.value_integer)
        )
    where
        c.operator = 'eq-picker' and
        (c.kind is null or c.kind = 'brand')
    union all
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_toggle h on (
            h.trait = c.trait and
            h.value = c.value
        )
    where
        c.operator = 'eq-toggle'
    union all
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_number h on (
            h.trait = c.trait
        )
    where
        typeof(c.value) in ('integer', 'real') and
        case c.operator
            when 'eq-number' then h.value = c.value
            when 'min' then h.value >= c.value
            when 'max' then h.value <= c.value
            else 0
        end
    union all
    -- a range lies within bounds as a whole, covers what's within its bounds, either side open when absent
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_range h on (
            h.trait = c.trait
        )
    where
        case c.operator
            when 'min' then typeof(c.value) in ('integer', 'real') and h.min >= c.value
            when 'max' then typeof(c.value) in ('integer', 'real') and h.max <= c.value
            when 'covers' then
                (h.min is null or c.min is null or h.min <= c.min) and
                (h.max is null or c.max is null or h.max >= c.max)
            else 0
        end
    union all
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_text h on (
            h.trait = c.trait
        )
    where
        c.operator = 'eq-text' and
        typeof(c.value) = 'text' and
        std_lower(h.value) = std_lower(c.value)
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_text h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_toggle h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_number h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_range h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_brand_picker h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
), termed(id) as materialized (
    select
        id
    from
        named
    where
        entity_kind = 'brand'
    group by
        id
    having
        count(distinct term) = (
            select
                count(distinct value)
            from
                json_each(@terms)
        )
), filtered(id) as materialized (
    select
        id
    from
        hit
    group by
        id
    having
        count(distinct grp) = (
            select
                count(distinct grp)
            from
                criteria
        )
)
select
    e.id,
    e.sort
from
    candidates e
where
    e.entity_kind = 'brand' and
    (
        not exists (
            select
                1
            from
                json_each(@terms)
        ) or
        e.id in (
            select
                id
            from
                termed
        )
    ) and
    (
        not exists (
            select
                1
            from
                criteria
        ) or
        e.id in (
            select
                id
            from
                filtered
        )
    );

-- name: GetQueryBrandsPaged :many
-- column: id text not null
-- page of `GetQueryBrands` at @offset of @limit, by the count in derived of devices linking them first (as their options are, see `GetQueryTraitOptionsPaged`), then by name
-- * counted per brand linked before aliases are followed, duplicates left out as a set, rather than per device
-- * counted brands are looked up among those matching rather than the other way around, as counts aren't indexed
-- include: GetQueryBrands as matching
with brand_counted(id, count) as materialized (
    select
        coalesce(a.value, l.brand),
        sum(l.count)
    from (
        select
            b.value brand,
            sum(dd.count) count
        from
            head_device_picker b join derived_device dd on (
                dd.id = b.id
            )
        where
            b.trait = 'v1-brand' and
            b.id not in (
                select
                    id
                from
                    head_device_picker
                where
                    trait = 'v1-duplicate-of'
            )
        group by
            1
    ) l left join head_brand_picker a on (
        a.id = l.brand and
        a.trait = 'v1-alias-of'
    )
    group by
        1
)
select
    id
from (
    select
        m.id,
        b.count,
        m.sort
    from
        brand_counted b join matching m on (
            m.id = b.id
        )
    union all
    select
        m.id,
        null,
        m.sort
    from
        matching m
    where
        m.id not in (
            select
                id
            from
                brand_counted
        )
)
order by
    count desc nulls last,
    sort,
    id
limit
    @limit
offset
    @offset;

-- name: GetQueryCategories :many
-- column: sort text not null
-- categories (see `GetQueryEntityCandidates`)
-- * @terms: json array of lower-cased tokens, each to be contained in names
-- * @filters: see `GetQueryFilters`, those of the same trait and operator match any, others match all
-- * @parent: direct children of a category, top-level categories when empty, any when `null`
-- filters are matched from the traits they name, once each, rather than per category
-- include: GetQueryEntityCandidatesSorted as candidates
-- include: GetQueryFilters as criteria materialized
-- include: GetQueryNamed as named materialized
with hit(grp, id) as (
    -- pickers by value, integers by their canonical text
    select
        c.grp,
        h.id
    from
        criteria c join head_category_picker h on (
            h.trait = c.trait and
            h.value in (c.value, c.value_integer)
        )
    where
        c.operator = 'eq-picker' and
        (c.kind is null or c.kind = 'category')
    union all
    select
        c.grp,
        h.id
    from
        criteria c join head_category_toggle h on (
            h.trait = c.trait and
            h.value = c.value
        )
    where
        c.operator = 'eq-toggle'
    union all
    select
        c.grp,
        h.id
    from
        criteria c join head_category_number h on (
            h.trait = c.trait
        )
    where
        typeof(c.value) in ('integer', 'real') and
        case c.operator
            when 'eq-number' then h.value = c.value
            when 'min' then h.value >= c.value
            when 'max' then h.value <= c.value
            else 0
        end
    union all
    -- a range lies within bounds as a whole, covers what's within its bounds, either side open when absent
    select
        c.grp,
        h.id
    from
        criteria c join head_category_range h on (
            h.trait = c.trait
        )
    where
        case c.operator
            when 'min' then typeof(c.value) in ('integer', 'real') and h.min >= c.value
            when 'max' then typeof(c.value) in ('integer', 'real') and h.max <= c.value
            when 'covers' then
                (h.min is null or c.min is null or h.min <= c.min) and
                (h.max is null or c.max is null or h.max >= c.max)
            else 0
        end
    union all
    select
        c.grp,
        h.id
    from
        criteria c join head_category_text h on (
            h.trait = c.trait
        )
    where
        c.operator = 'eq-text' and
        typeof(c.value) = 'text' and
        std_lower(h.value) = std_lower(c.value)
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_category_text h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_category_toggle h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_category_number h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_category_range h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
    union all
    -- carrying the trait at all, a branch per type, so that each is looked up by trait
    select
        c.grp,
        h.id
    from
        criteria c join head_category_picker h on (
            h.trait = c.trait
        )
    where
        c.operator = 'exists'
), termed(id) as materialized (
    select
        id
    from
        named
    where
        entity_kind = 'category'
    group by
        id
    having
        count(distinct term) = (
            select
                count(distinct value)
            from
                json_each(@terms)
        )
), filtered(id) as materialized (
    select
        id
    from
        hit
    group by
        id
    having
        count(distinct grp) = (
            select
                count(distinct grp)
            from
                criteria
        )
)
select
    e.id,
    e.sort
from
    candidates e
where
    e.entity_kind = 'category' and
    (
        @parent is null or
        ifnull(
            (
                select
                    p.value
                from
                    head_category_picker p
                where
                    p.id = e.id and
                    p.trait = 'v1-parent'
            ),
            ''
        ) = @parent
    ) and
    (
        not exists (
            select
                1
            from
                json_each(@terms)
        ) or
        e.id in (
            select
                id
            from
                termed
        )
    ) and
    (
        not exists (
            select
                1
            from
                criteria
        ) or
        e.id in (
            select
                id
            from
                filtered
        )
    );

-- name: GetQueryCategoriesPaged :many
-- page of `GetQueryCategories` at @offset of @limit, by name
-- include: GetQueryCategories as matching
select
    m.id
from
    matching m
order by
    m.sort,
    m.id
limit
    @limit
offset
    @offset;

-- name: GetQueryEntities :many
-- column: sort text not null
-- entities of a kind, see `GetQueryDevices`, `GetQueryBrands`, `GetQueryCategories`
-- include: GetQueryDevices as devices
-- include: GetQueryBrands as brands
-- include: GetQueryCategories as categories
select
    id,
    sort
from
    devices
where
    @kind = 'device'
union all
select
    id,
    sort
from
    brands
where
    @kind = 'brand'
union all
select
    id,
    sort
from
    categories
where
    @kind = 'category';

-- name: GetQueryDimensions :many
-- column: option text
-- column: min real
-- column: max real
-- per-trait value distribution of entities of `GetQueryEntities`
-- * `options`: toggles (`true` / `false`) and pickers, entities carrying each option, most counted first
-- * `bounds`: numbers and ranges, least and greatest bound across entities
-- * `presence`: text, entities carrying it
-- a branch per kind and type, those of other kinds skipped at runtime
-- include: GetQueryEntities as matching materialized
select
    h.trait,
    'options' kind,
    iif(h.value, 'true', 'false') option,
    count(distinct h.id) count,
    null min,
    null max
from
    matching m join head_brand_toggle h on (
        h.id = m.id
    )
where
    @kind = 'brand'
group by
    h.trait,
    h.value
union all
select
    h.trait,
    'options',
    cast(h.value as text),
    count(distinct h.id),
    null,
    null
from
    matching m join head_brand_picker h on (
        h.id = m.id
    )
where
    @kind = 'brand'
group by
    h.trait,
    h.value
union all
select
    trait,
    'bounds',
    null,
    count(distinct id),
    min(lower),
    max(upper)
from (
    select
        h.trait,
        h.id,
        h.value lower,
        h.value upper
    from
        matching m join head_brand_number h on (
            h.id = m.id
        )
    union all
    select
        h.trait,
        h.id,
        coalesce(h.min, h.max),
        coalesce(h.max, h.min)
    from
        matching m join head_brand_range h on (
            h.id = m.id
        )
)
where
    @kind = 'brand'
group by
    trait
union all
select
    h.trait,
    'presence',
    null,
    count(distinct h.id),
    null,
    null
from
    matching m join head_brand_text h on (
        h.id = m.id
    )
where
    @kind = 'brand'
group by
    h.trait
union all
select
    h.trait,
    'options' kind,
    iif(h.value, 'true', 'false') option,
    count(distinct h.id) count,
    null min,
    null max
from
    matching m join head_device_toggle h on (
        h.id = m.id
    )
where
    @kind = 'device'
group by
    h.trait,
    h.value
union all
select
    h.trait,
    'options',
    cast(h.value as text),
    count(distinct h.id),
    null,
    null
from
    matching m join head_device_picker h on (
        h.id = m.id
    )
where
    @kind = 'device'
group by
    h.trait,
    h.value
union all
select
    trait,
    'bounds',
    null,
    count(distinct id),
    min(lower),
    max(upper)
from (
    select
        h.trait,
        h.id,
        h.value lower,
        h.value upper
    from
        matching m join head_device_number h on (
            h.id = m.id
        )
    union all
    select
        h.trait,
        h.id,
        coalesce(h.min, h.max),
        coalesce(h.max, h.min)
    from
        matching m join head_device_range h on (
            h.id = m.id
        )
)
where
    @kind = 'device'
group by
    trait
union all
select
    h.trait,
    'presence',
    null,
    count(distinct h.id),
    null,
    null
from
    matching m join head_device_text h on (
        h.id = m.id
    )
where
    @kind = 'device'
group by
    h.trait
union all
select
    h.trait,
    'options' kind,
    iif(h.value, 'true', 'false') option,
    count(distinct h.id) count,
    null min,
    null max
from
    matching m join head_category_toggle h on (
        h.id = m.id
    )
where
    @kind = 'category'
group by
    h.trait,
    h.value
union all
select
    h.trait,
    'options',
    cast(h.value as text),
    count(distinct h.id),
    null,
    null
from
    matching m join head_category_picker h on (
        h.id = m.id
    )
where
    @kind = 'category'
group by
    h.trait,
    h.value
union all
select
    trait,
    'bounds',
    null,
    count(distinct id),
    min(lower),
    max(upper)
from (
    select
        h.trait,
        h.id,
        h.value lower,
        h.value upper
    from
        matching m join head_category_number h on (
            h.id = m.id
        )
    union all
    select
        h.trait,
        h.id,
        coalesce(h.min, h.max),
        coalesce(h.max, h.min)
    from
        matching m join head_category_range h on (
            h.id = m.id
        )
)
where
    @kind = 'category'
group by
    trait
union all
select
    h.trait,
    'presence',
    null,
    count(distinct h.id),
    null,
    null
from
    matching m join head_category_text h on (
        h.id = m.id
    )
where
    @kind = 'category'
group by
    h.trait
order by
    1,
    4 desc,
    3;

-- name: GetQueryEntityTraits :many
-- column: entity_kind text not null
-- column: value text not null
-- traits of served entities (see `GetQueryEntityCandidates`) of a kind (@identifiers being a json array), along with those of served entities they link to, names of served entities those link to, with the source of the change that last set them
-- * values as json, as `head_entity` has them, rather than through it, as join terms aren't pushed into its branches
-- * links of traits holding multiple followed within @offset / @limit, those of @trait alone when given
-- * joins are ordered by hand, as the planner otherwise drives them from definitions or all of `history_change_entity`
-- include: GetQueryEntityCandidates as candidates
with requested(entity_kind, id) as materialized (
    select
        @kind,
        value
    from
        json_each(@identifiers)
), linked(entity_kind, id) as (
    select
        substr(d.value ->> '$.resource.id', 8),
        cast(p.value as text)
    from
        requested r cross join head_brand_picker p cross join head_trait_definition d
    where
        r.entity_kind = 'brand' and
        p.id = r.id and
        d.entity_kind = 'brand' and
        d.trait = p.trait and
        json_valid(d.value, 2) and
        d.value ->> '$.resource.type' = 'internal' and
        d.value ->> '$.resource.id' like 'entity-%' and
        (@trait is null or p.trait = @trait) and
        -- single links are at position -1
        (p.position < 0 or (p.position >= @offset and p.position < @offset + @limit))
    union all
    select
        substr(d.value ->> '$.resource.id', 8),
        cast(p.value as text)
    from
        requested r cross join head_device_picker p cross join head_trait_definition d
    where
        r.entity_kind = 'device' and
        p.id = r.id and
        d.entity_kind = 'device' and
        d.trait = p.trait and
        json_valid(d.value, 2) and
        d.value ->> '$.resource.type' = 'internal' and
        d.value ->> '$.resource.id' like 'entity-%' and
        (@trait is null or p.trait = @trait) and
        -- single links are at position -1
        (p.position < 0 or (p.position >= @offset and p.position < @offset + @limit))
    union all
    select
        substr(d.value ->> '$.resource.id', 8),
        cast(p.value as text)
    from
        requested r cross join head_category_picker p cross join head_trait_definition d
    where
        r.entity_kind = 'category' and
        p.id = r.id and
        d.entity_kind = 'category' and
        d.trait = p.trait and
        json_valid(d.value, 2) and
        d.value ->> '$.resource.type' = 'internal' and
        d.value ->> '$.resource.id' like 'entity-%' and
        (@trait is null or p.trait = @trait) and
        -- single links are at position -1
        (p.position < 0 or (p.position >= @offset and p.position < @offset + @limit))
), entities(entity_kind, id) as materialized (
    select
        entity_kind,
        id
    from
        requested
    union
    select
        entity_kind,
        id
    from
        linked
), named(entity_kind, id) as materialized (
    -- linked to by linked entities, titling their links
    select
        substr(d.value ->> '$.resource.id', 8),
        cast(p.value as text)
    from
        linked r cross join head_brand_picker p cross join head_trait_definition d
    where
        r.entity_kind = 'brand' and
        p.id = r.id and
        d.entity_kind = 'brand' and
        d.trait = p.trait and
        json_valid(d.value, 2) and
        d.value ->> '$.resource.type' = 'internal' and
        d.value ->> '$.resource.id' like 'entity-%'
    union all
    select
        substr(d.value ->> '$.resource.id', 8),
        cast(p.value as text)
    from
        linked r cross join head_device_picker p cross join head_trait_definition d
    where
        r.entity_kind = 'device' and
        p.id = r.id and
        d.entity_kind = 'device' and
        d.trait = p.trait and
        json_valid(d.value, 2) and
        d.value ->> '$.resource.type' = 'internal' and
        d.value ->> '$.resource.id' like 'entity-%'
    union all
    select
        substr(d.value ->> '$.resource.id', 8),
        cast(p.value as text)
    from
        linked r cross join head_category_picker p cross join head_trait_definition d
    where
        r.entity_kind = 'category' and
        p.id = r.id and
        d.entity_kind = 'category' and
        d.trait = p.trait and
        json_valid(d.value, 2) and
        d.value ->> '$.resource.type' = 'internal' and
        d.value ->> '$.resource.id' like 'entity-%'
    except
    select
        entity_kind,
        id
    from
        entities
), present(entity_kind, id) as (
    select
        e.entity_kind,
        e.id
    from
        entities e
    where
        exists (
            select
                1
            from
                candidates s
            where
                s.entity_kind = e.entity_kind and
                s.id = e.id
        )
), traits(entity_kind, id, trait, language, value, history_hash) as materialized (
    select
        'brand',
        h.id,
        h.trait,
        h.language,
        json_quote(h.value),
        h.history_hash
    from
        present e join head_brand_text h on (
            e.entity_kind = 'brand' and
            h.id = e.id
        )
    union all
    select
        'brand',
        h.id,
        h.trait,
        null,
        iif(h.value, 'true', 'false'),
        h.history_hash
    from
        present e join head_brand_toggle h on (
            e.entity_kind = 'brand' and
            h.id = e.id
        )
    union all
    select
        'brand',
        h.id,
        h.trait,
        null,
        json_quote(h.value),
        h.history_hash
    from
        present e join head_brand_number h on (
            e.entity_kind = 'brand' and
            h.id = e.id
        )
    union all
    select
        'brand',
        h.id,
        h.trait,
        null,
        json_patch('{}', json_object('min', h.min, 'max', h.max)),
        h.history_hash
    from
        present e join head_brand_range h on (
            e.entity_kind = 'brand' and
            h.id = e.id
        )
    union all
    select
        'brand',
        h.id,
        h.trait,
        null,
        iif(min(h.position) < 0, json_quote(h.value), json_group_array(h.value order by h.position)),
        h.history_hash
    from
        present e cross join head_brand_picker h on (
            e.entity_kind = 'brand' and
            h.id = e.id
        )
    group by
        h.id,
        h.trait
    union all
    select
        'brand',
        h.id,
        h.trait,
        h.language,
        json_quote(h.value),
        h.history_hash
    from
        named n cross join head_brand_text h on (
            n.entity_kind = 'brand' and
            h.id = n.id and
            h.trait = 'v1-name'
        )
    where
        exists (
            select
                1
            from
                candidates s
            where
                s.entity_kind = n.entity_kind and
                s.id = n.id
        )
    union all
    select
        'device',
        h.id,
        h.trait,
        h.language,
        json_quote(h.value),
        h.history_hash
    from
        present e join head_device_text h on (
            e.entity_kind = 'device' and
            h.id = e.id
        )
    union all
    select
        'device',
        h.id,
        h.trait,
        null,
        iif(h.value, 'true', 'false'),
        h.history_hash
    from
        present e join head_device_toggle h on (
            e.entity_kind = 'device' and
            h.id = e.id
        )
    union all
    select
        'device',
        h.id,
        h.trait,
        null,
        json_quote(h.value),
        h.history_hash
    from
        present e join head_device_number h on (
            e.entity_kind = 'device' and
            h.id = e.id
        )
    union all
    select
        'device',
        h.id,
        h.trait,
        null,
        json_patch('{}', json_object('min', h.min, 'max', h.max)),
        h.history_hash
    from
        present e join head_device_range h on (
            e.entity_kind = 'device' and
            h.id = e.id
        )
    union all
    select
        'device',
        h.id,
        h.trait,
        null,
        iif(min(h.position) < 0, json_quote(h.value), json_group_array(h.value order by h.position)),
        h.history_hash
    from
        present e cross join head_device_picker h on (
            e.entity_kind = 'device' and
            h.id = e.id
        )
    group by
        h.id,
        h.trait
    union all
    select
        'device',
        h.id,
        h.trait,
        h.language,
        json_quote(h.value),
        h.history_hash
    from
        named n cross join head_device_text h on (
            n.entity_kind = 'device' and
            h.id = n.id and
            h.trait = 'v1-name'
        )
    where
        exists (
            select
                1
            from
                candidates s
            where
                s.entity_kind = n.entity_kind and
                s.id = n.id
        )
    union all
    select
        'category',
        h.id,
        h.trait,
        h.language,
        json_quote(h.value),
        h.history_hash
    from
        present e join head_category_text h on (
            e.entity_kind = 'category' and
            h.id = e.id
        )
    union all
    select
        'category',
        h.id,
        h.trait,
        null,
        iif(h.value, 'true', 'false'),
        h.history_hash
    from
        present e join head_category_toggle h on (
            e.entity_kind = 'category' and
            h.id = e.id
        )
    union all
    select
        'category',
        h.id,
        h.trait,
        null,
        json_quote(h.value),
        h.history_hash
    from
        present e join head_category_number h on (
            e.entity_kind = 'category' and
            h.id = e.id
        )
    union all
    select
        'category',
        h.id,
        h.trait,
        null,
        json_patch('{}', json_object('min', h.min, 'max', h.max)),
        h.history_hash
    from
        present e join head_category_range h on (
            e.entity_kind = 'category' and
            h.id = e.id
        )
    union all
    select
        'category',
        h.id,
        h.trait,
        null,
        iif(min(h.position) < 0, json_quote(h.value), json_group_array(h.value order by h.position)),
        h.history_hash
    from
        present e cross join head_category_picker h on (
            e.entity_kind = 'category' and
            h.id = e.id
        )
    group by
        h.id,
        h.trait
    union all
    select
        'category',
        h.id,
        h.trait,
        h.language,
        json_quote(h.value),
        h.history_hash
    from
        named n cross join head_category_text h on (
            n.entity_kind = 'category' and
            h.id = n.id and
            h.trait = 'v1-name'
        )
    where
        exists (
            select
                1
            from
                candidates s
            where
                s.entity_kind = n.entity_kind and
                s.id = n.id
        )
)
select
    t.entity_kind,
    t.id,
    t.trait,
    t.language,
    t.value,
    t.history_hash,
    hc.source
from
    traits t cross join history_change_entity hc on (
        hc.history_hash = t.history_hash and
        hc.entity_kind = t.entity_kind and
        hc.entity_id = t.id and
        hc.trait = t.trait and
        ifnull(hc.language, '') = ifnull(t.language, '')
    );

-- name: GetQueryTraitOptionTitles :many
-- column: value text not null
-- column: title text
-- column: description text
-- titles of options of a picker per language
-- * static options titled by translations of the trait
-- * served entities by their name, traits by their label
-- * `csa-vendor` titled by vendors
with definition as (
    select
        value,
        value ->> '$.resource.type' resource_type,
        value ->> '$.resource.id' resource_id
    from
        head_trait_definition
    where
        entity_kind = @kind and
        trait = @trait and
        json_valid(value, 2) and
        value ->> '$.type' = 'picker'
)
select
    o.value ->> '$.id' value,
    t.language,
    json_extract(t.value, '$.options.' || json_quote(o.value ->> '$.id') || '.title') title,
    json_extract(t.value, '$.options.' || json_quote(o.value ->> '$.id') || '.subtitle') description
from
    definition d join json_each(d.value, '$.options') o join head_trait_translation t on (
        t.entity_kind = @kind and
        t.trait = @trait
    )
where
    d.resource_type = 'none' and
    json_valid(t.value)
union all
select
    n.id,
    ifnull(n.language, 'en'),
    n.value,
    null
from
    definition d join head_brand_text n on (
        n.trait = 'v1-name'
    )
where
    d.resource_type = 'internal' and
    d.resource_id = 'entity-brand'
union all
select
    n.id,
    ifnull(n.language, 'en'),
    n.value,
    null
from
    definition d join head_device_text n on (
        n.trait = 'v1-name'
    )
where
    d.resource_type = 'internal' and
    d.resource_id = 'entity-device'
union all
select
    n.id,
    ifnull(n.language, 'en'),
    n.value,
    null
from
    definition d join head_category_text n on (
        n.trait = 'v1-name'
    )
where
    d.resource_type = 'internal' and
    d.resource_id = 'entity-category'
union all
select
    t.trait,
    t.language,
    t.value ->> '$.label',
    nullif(t.value ->> '$.description', '')
from
    definition d join head_trait_translation t on (
        t.entity_kind = substr(d.resource_id, 7)
    )
where
    d.resource_type = 'internal' and
    d.resource_id like 'trait-%' and
    json_valid(t.value)
union all
select
    cast(v.vid as text),
    'en',
    coalesce(v.name, v.company_preferred_name, v.company_legal_name),
    null
from
    definition d join external_dcl_vendor v
where
    d.resource_type = 'external' and
    d.resource_id = 'csa-vendor';

-- name: GetQueryTraitOptions :many
-- column: value text not null
-- column: entity_kind text
-- options of a picker, the entity kind of those picking served entities, along with what they're sorted by
-- * static options in order
-- * served entities by name, traits by id, duplicate devices left out
-- * external resources stored in the index, those shipped as data files are listed outside of the database
-- * @terms: json array of lower-cased tokens, each to be contained in the option or its titles (see `GetQueryTraitOptionTitles`)
-- include: GetQueryTraitOptionTitles as titles
-- include: GetQueryEntityCandidatesSorted as candidates
with definition as (
    select
        value,
        value ->> '$.resource.type' resource_type,
        value ->> '$.resource.id' resource_id
    from
        head_trait_definition
    where
        entity_kind = @kind and
        trait = @trait and
        json_valid(value, 2) and
        value ->> '$.type' = 'picker'
), options(value, entity_kind, sort) as (
    select
        o.value ->> '$.id',
        null,
        o.key
    from
        definition d join json_each(d.value, '$.options') o
    where
        d.resource_type = 'none'
    union all
    select
        s.id,
        s.entity_kind,
        s.sort
    from
        definition d join candidates s on (
            s.entity_kind = substr(d.resource_id, 8)
        )
    where
        d.resource_type = 'internal' and
        d.resource_id like 'entity-%' and
        not exists (
            select
                1
            from
                head_device_picker x
            where
                s.entity_kind = 'device' and
                x.id = s.id and
                x.trait = 'v1-duplicate-of'
        )
    union all
    select
        t.trait,
        null,
        t.trait
    from
        definition d join head_trait_definition t on (
            t.entity_kind = substr(d.resource_id, 7)
        )
    where
        d.resource_type = 'internal' and
        d.resource_id like 'trait-%' and
        json_valid(t.value, 2) and
        t.value ->> '$.type' in ('number', 'range', 'text', 'toggle', 'picker')
    union all
    select
        cast(v.vid as text),
        null,
        std_lower(coalesce(v.name, v.company_preferred_name, v.company_legal_name, v.vid))
    from
        definition d join external_dcl_vendor v
    where
        d.resource_type = 'external' and
        d.resource_id = 'csa-vendor'
)
select
    o.value,
    o.entity_kind,
    o.sort
from
    options o
where
    not exists (
        select
            1
        from
            json_each(@terms) t
        where
            instr(
                std_lower(concat_ws(
                    char(10),
                    o.value,
                    (
                        select
                            group_concat(ti.title, char(10))
                        from
                            titles ti
                        where
                            ti.value = o.value
                    )
                )),
                t.value
            ) = 0
    );

-- name: GetQueryTraitOptionsPaged :many
-- column: value text not null
-- column: language text
-- column: title text
-- column: description text
-- page of `GetQueryTraitOptions` at @offset of @limit, titled per language (see `GetQueryTraitOptionTitles`)
-- * brands and devices by their count in derived first, devices by their own, brands by those of devices linking them that aren't a duplicate, aliases counting toward the brand they are an alias of
-- include: GetQueryTraitOptions as matched
-- include: GetQueryTraitOptionTitles as titles
with brand_counted(id, count) as materialized (
    select
        coalesce(a.value, l.brand),
        sum(l.count)
    from (
        select
            b.value brand,
            sum(dd.count) count
        from
            head_device_picker b join derived_device dd on (
                dd.id = b.id
            )
        where
            b.trait = 'v1-brand' and
            b.id not in (
                select
                    id
                from
                    head_device_picker
                where
                    trait = 'v1-duplicate-of'
            )
        group by
            1
    ) l left join head_brand_picker a on (
        a.id = l.brand and
        a.trait = 'v1-alias-of'
    )
    group by
        1
), page as (
    select
        m.value,
        case m.entity_kind
            when 'device' then (
                select
                    dd.count
                from
                    derived_device dd
                where
                    dd.id = m.value
            )
            when 'brand' then (
                select
                    b.count
                from
                    brand_counted b
                where
                    b.id = m.value
            )
        end count,
        m.sort
    from
        matched m
    order by
        count desc nulls last,
        sort,
        value
    limit
        @limit
    offset
        @offset
)
select
    p.value,
    t.language,
    t.title,
    t.description
from
    page p left join titles t on (
        t.value = p.value and
        t.title is not null
    )
order by
    p.count desc nulls last,
    p.sort,
    p.value,
    t.language;

-- name: GetQueryVendorTitles :many
-- column: value text not null
-- column: title text not null
-- titles of dcl vendors (@vids being a json array), named by their name, otherwise their preferred or legal company name
select
    cast(vid as text) value,
    coalesce(name, company_preferred_name, company_legal_name) title
from
    external_dcl_vendor
where
    cast(vid as text) in (
        select
            cast(value as text)
        from
            json_each(@vids)
    ) and
    coalesce(name, company_preferred_name, company_legal_name) is not null;
