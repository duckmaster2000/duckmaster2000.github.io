from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
sale_id,neighborhood,property_type,sale_price,bedrooms,floor_area_sqft,lot_area_sqft,sale_year
H2,Riverside,Apartment ,710000,2,2022,4638,2021
H18,station quarter,Apartment,,6,1683,,2025
H15,MARKET HILL,House,441000,6,1310,,2020
H18,station quarter,Apartment,,6,1683,,2025
H69,  market hill ,APARTMENT,300000,,1509,4201,2013
H6,NEW HARBOUR, Apartment,-100000,6,969,,2002
H61,New Harbour,apartment,717000,2,1342,6207,2018
H51,riverside,House,507000,6,1147,2726,unknown
H19,Riverside,  apartment ,N/A,5,1173,3443,2017
"""

LOOKUP = """\
neighborhood,planning_zone,borough
Riverside,Zone A,East
Market Hill,Zone B,East
Station Quarter,Zone C,North
"""

cleaning(("sales", "sales.csv"), ("areas", "neighborhoods.csv"), "sale_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct neighborhoods", "duplicate copies", "sale prices that are not numbers", "% of rows with no lot_area_sqft", "neighborhoods not in the lookup"],
         part_c=["sales", "imputed lot areas", "median sale price", "property type with the highest mean price per sqft", "planning zone with the highest total price", "% of sales that are Premium"])
