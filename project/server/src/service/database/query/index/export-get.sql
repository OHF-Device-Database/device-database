-- name: GetExportDevices :many
select
    d.id,
    d.integration,
    d.manufacturer,
    d.model,
    d.model_id,
    d.entities,
    d.derived_device_id_canonical
from
    derived_device d
order by
    d.id;

-- name: GetExportDclVendors :many
-- column: landing_page_url text
select
    vid,
    name,
    company_legal_name,
    company_preferred_name,
    nullif(trim(landing_page_url), '') landing_page_url
from
    external_dcl_vendor;

-- name: GetExportDclModels :many
-- column: cd_certificate_id text
-- column: transport text
-- column: user_manual_url text
-- column: support_url text
-- column: product_url text
-- certificate of the latest certification, transports comma-separated across certifications
select
    m.vid,
    m.pid,
    m.product_name,
    m.product_label,
    m.part_number,
    m.commissioning_custom_flow,
    nullif(trim(m.user_manual_url), '') user_manual_url,
    nullif(trim(m.support_url), '') support_url,
    nullif(trim(m.product_url), '') product_url,
    (
        select
            nullif(trim(c.cd_certificate_id), '')
        from
            external_dcl_compliance c
        where
            c.vid = m.vid and
            c.pid = m.pid and
            c.certification_type = 'matter' and
            c.certification_status = 2 and
            nullif(trim(c.cd_certificate_id), '') is not null
        order by
            c.date desc,
            c.software_version desc
        limit 1
    ) cd_certificate_id,
    (
        select
            group_concat(c.transport, ',')
        from
            external_dcl_compliance c
        where
            c.vid = m.vid and
            c.pid = m.pid and
            c.certification_type = 'matter' and
            c.certification_status = 2
    ) transport
from
    external_dcl_model m;


-- name: GetExportHeadTraitDefinitions :many
select
    entity_kind,
    trait,
    value
from
    head_trait_definition;

-- name: GetExportHeadTraitTranslations :many
select
    entity_kind,
    trait,
    language,
    value
from
    head_trait_translation;

-- name: GetExportHeadBrands :many
-- column: value text not null
-- values as json (see `head_entity`), source of the change that last set the trait
select
    h.id,
    h.trait,
    h.language,
    h.value,
    hc.source
from
    head_entity h join history_change_entity hc on (
        hc.history_hash = h.history_hash and
        hc.entity_kind = h.entity_kind and
        hc.entity_id = h.id and
        hc.trait = h.trait and
        ifnull(hc.language, '') = ifnull(h.language, '')
    )
where
    h.entity_kind = 'brand';

-- name: GetExportHeadDevices :many
-- column: value text not null
-- values as json (see `head_entity`), source of the change that last set the trait
select
    h.id,
    h.trait,
    h.language,
    h.value,
    hc.source
from
    head_entity h join history_change_entity hc on (
        hc.history_hash = h.history_hash and
        hc.entity_kind = h.entity_kind and
        hc.entity_id = h.id and
        hc.trait = h.trait and
        ifnull(hc.language, '') = ifnull(h.language, '')
    )
where
    h.entity_kind = 'device';

-- name: GetExportHeadCategories :many
-- column: value text not null
-- values as json (see `head_entity`), source of the change that last set the trait
select
    h.id,
    h.trait,
    h.language,
    h.value,
    hc.source
from
    head_entity h join history_change_entity hc on (
        hc.history_hash = h.history_hash and
        hc.entity_kind = h.entity_kind and
        hc.entity_id = h.id and
        hc.trait = h.trait and
        ifnull(hc.language, '') = ifnull(h.language, '')
    )
where
    h.entity_kind = 'category';
