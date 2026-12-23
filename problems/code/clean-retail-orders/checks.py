from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
line_id,order_id,product,category,quantity,unit_price,discount
L33,O35,Wireless Mouse ,Home,ten,-5.00,?
 L4,O13, Yoga Mat,  home ,6,N/A,
L46,O19,Wireless Mouse,Electronics ,3,31.87,0.2
L7,O47,Yoga Mat ,Electronics ,3,32.45,
L32,O4, Yoga Mat,Electronics,2,8.11,1.5
L68,O53,  wireless mouse ,Electronics,12,50.77,0.3
L60,O35 ,Notebook,ELECTRONICS,1, ,
L21,O5,Travel Pillow,HOME,12,32.59,
L68,O53,  wireless mouse ,Electronics,12,50.77,0.3
"""

LOOKUP = """\
product,department
Desk Lamp,Home
Wireless Mouse,Accessories
Notebook,Stationery
Yoga Mat,Outdoors
"""

cleaning(("lines", "order_lines.csv"), ("products", "products.csv"), "line_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct product names", "duplicate copies", "quantities that are not numbers", "% of rows with no unit_price", "products not in the lookup"],
         part_c=["order lines", "imputed discounts", "total net revenue", "category with the greatest net revenue", "mean net revenue of electronics", "% of lines with a discount above 0.20"])
