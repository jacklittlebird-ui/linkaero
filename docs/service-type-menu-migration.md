# Shared Service Type menu

The additive enum migration permits existing Clearance handling service choices to be saved in the operational `service_reports.handling_type` field. No flight identity columns, protected views, policies or grants change. The application labels this existing operational field Service Type and keeps provider work-order categories separate.

## Dependencies and impact

The service report form, exports, filters and contract billing consume the operational field. The monthly summary and existing views retain their definitions. Adding enum values does not rewrite rows or add query cost. Existing reports and invoices are not repriced or rewritten.

## Rollback

Restore the prior application menus to stop selecting the added values. Keep the additive enum values, since removing PostgreSQL enum values would require a breaking type replacement. Existing records remain readable. No data rollback is needed.