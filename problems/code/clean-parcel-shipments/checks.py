from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
shipment_id,depot,service,weight_kg,promised_days,actual_days,shipping_cost
P59,River Park,Express ,14.1,5,8,38.22
P50,AIRPORT,  standard ,N/A,3,3,
P33,  temporary site ,Standard,3.4,1,1,--
P51,River Park ,STANDARD,8.8,1,8,28.38
P56,AIRPORT,  standard ,5.5,6,5,23.65
P9,River Park,Express ,4.5,2,4,-4.50
P44,Temporary Site,Standard,0.5,6,N/A,
P46,River Park,Express,2.7,2,,15.65
P44,Temporary Site,Standard,0.5,6,N/A,
"""

LOOKUP = """\
depot,region,depot_type
River Park,West,Hub
Airport,East,Hub
North Gate,North,Hub
"""

cleaning(("shipments", "shipments.csv"), ("depots", "depots.csv"), "shipment_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct depot names", "duplicate copies", "actual_days that are not numbers", "% of rows with no shipping_cost", "depots not in the lookup"],
         part_c=["shipments", "imputed costs", "mean delay in days", "region with the highest share of late deliveries", "mean shipping cost of express", "% of shipments that are Heavy"])
