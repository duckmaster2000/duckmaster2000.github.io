from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
delivery_id,restaurant,customer_type,distance_km,duration_min,delivery_fee,tip
D67,Night Kitchen,Member,5.3,40,,
D67,Night Kitchen,Member,5.3,40,,
D13,Taco Stand ,Member,7.7,26,2.01,3.68
D30,Taco Stand,Guest ,2.6,60,2.53, 
D61,Taco Stand,  member ,4.2,30,1.79,
D48,Night Kitchen,GUEST,6.1,,,6.27
D39,GOLDEN WOK,guest,2.9,12 units,-2.00,4.56
D2,Taco Stand,Member,4.1,35,,5.71
D54,  golden wok ,Member,2.6,44,-2.00,1.86
"""

LOOKUP = """\
restaurant,cuisine,service_zone
Golden Wok,Chinese,North
Taco Stand,Mexican,South
Noodle Bar,Chinese,South
"""

cleaning(("orders", "deliveries.csv"), ("restaurants", "restaurants.csv"), "delivery_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct restaurant names", "duplicate copies", "durations that are not numbers", "% of rows with no delivery_fee", "restaurants not in the lookup"],
         part_c=["deliveries", "imputed fees", "total paid", "cuisine with the highest mean duration", "mean speed for member customers", "% of deliveries that are Slow"])
