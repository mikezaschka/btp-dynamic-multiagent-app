using mock from '../db/schema';

@path: '/odata/v4/purchasing'
@requires: 'authenticated-user'
service PurchasingService {
  @odata.etag: 'note'
  entity Suppliers          as projection on mock.Suppliers;
  @readonly entity PurchaseOrders     as projection on mock.PurchaseOrders;
  @readonly entity PurchaseOrderItems as projection on mock.PurchaseOrderItems;
  entity Invoices           as projection on mock.Invoices;

  /** Releases an invoice for payment. Refused when it is not open or its supplier is blocked. */
  action   releaseInvoice(invoice : String(12) not null) returns Invoices;
  /** Blocks an invoice, with the reason in its note. */
  action   blockInvoice(invoice : String(12) not null, reason : String(200) not null) returns Invoices;
  /** The sum of the invoices of a supplier that are not paid. */
  function openAmount(supplier : String(10)) returns Decimal(15, 2);
}
