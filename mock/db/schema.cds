namespace mock;

entity CostCenters {
  key ID       : String(10)     @title: 'Cost centre';
      name     : String(60)     @title: 'Name';
      region   : String(10)     @title: 'Region';
      manager  : String(80)     @title: 'Manager';
      budget   : Decimal(15, 2) @title: 'Budget of the year';
      currency : String(3)      @title: 'Currency';
      postings : Association to many Postings on postings.costCenter = $self;
}

entity Postings {
  key ID          : String(12)     @title: 'Document';
      costCenter  : Association to CostCenters;
      account     : String(10)     @title: 'Account';
      accountName : String(60)     @title: 'Account name';
      month       : String(6)      @title: 'Month (YYYYMM)';
      postedOn    : Date           @title: 'Posting date';
      amount      : Decimal(15, 2) @title: 'Amount';
      planned     : Decimal(15, 2) @title: 'Planned amount';
      currency    : String(3)      @title: 'Currency';
      text        : String(120)    @title: 'Text';
}

entity Suppliers {
  key ID               : String(10)  @title: 'Supplier';
      name             : String(80)  @title: 'Name';
      country          : String(2)   @title: 'Country';
      email            : String(120) @title: 'E-mail';
      rating           : Integer     @title: 'Rating (1 to 5)';
      blocked          : Boolean     @title: 'Blocked';
      certificateUntil : Date        @title: 'Certificate valid until';
      note             : String(300) @title: 'Note';
      orders           : Association to many PurchaseOrders on orders.supplier = $self;
      invoices         : Association to many Invoices on invoices.supplier = $self;
}

entity PurchaseOrders {
  key ID         : String(10)     @title: 'Purchase order';
      supplier   : Association to Suppliers;
      costCenter : Association to CostCenters;
      orderedOn  : Date           @title: 'Ordered on';
      deliveryOn : Date           @title: 'Delivery date';
      status     : String(12)     @title: 'Status';
      amount     : Decimal(15, 2) @title: 'Amount';
      currency   : String(3)      @title: 'Currency';
      items      : Composition of many PurchaseOrderItems on items.order = $self;
}

entity PurchaseOrderItems {
  key ID       : String(14)     @title: 'Item';
      order    : Association to PurchaseOrders;
      material : String(20)     @title: 'Material';
      text     : String(80)     @title: 'Description';
      quantity : Integer        @title: 'Quantity';
      price    : Decimal(15, 2) @title: 'Price';
}

entity Invoices {
  key ID         : String(12)     @title: 'Invoice';
      supplier   : Association to Suppliers;
      order      : Association to PurchaseOrders;
      reference  : String(40)     @title: 'Reference of the supplier';
      receivedOn : Date           @title: 'Received on';
      dueOn      : Date           @title: 'Due on';
      amount     : Decimal(15, 2) @title: 'Amount';
      currency   : String(3)      @title: 'Currency';
      status     : String(12)     @title: 'Status';
      note       : String(300)    @title: 'Note';
}
