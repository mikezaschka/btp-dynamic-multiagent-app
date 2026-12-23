using mock from '../db/schema';

/** Read as OData V2 at /odata/v2/finance and as V4 at /odata/v4/finance. */
@path: '/odata/v4/finance'
@requires: 'authenticated-user'
service FinanceService {
  @readonly entity CostCenters as projection on mock.CostCenters;
  @readonly entity Postings    as projection on mock.Postings;

  /** What a cost centre has left of its budget this year. */
  function remainingBudget(costCenter : String(10)) returns Decimal(15, 2);
}
