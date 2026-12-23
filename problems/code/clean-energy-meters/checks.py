from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
interval_id,building,timestamp,kwh,occupancy,meter_status
I12,East Tower,2025-08-26 13:30,69.0,102,estimated
I8,Boat House ,2025-09-12 17:45,3.6,,ok
I22,Main Library, 2025-03-08 21:00,12 units,32,Ok
I33,East Tower,,16.2,67,Estimated
I47, Main Library,2025-04-24 03:00,,133,estimated
I28,East Tower,2025-03-04 14:15,35.5,113,ok
I11,  east tower ,2025-08-12 18:45,30.2,122,ESTIMATED
 I40,Sports Centre,2025-01-12 19:00,22.5,11,Estimated
I22,Main Library, 2025-03-08 21:00,12 units,32,Ok
"""

LOOKUP = """\
building,building_type,campus
Main Library,Library,North
Sports Centre,Leisure,South
East Tower,Office,City
"""

cleaning(("meter", "meter_readings.csv"), ("buildings", "buildings.csv"), "interval_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct building names", "duplicate copies", "kwh values that are not numbers", "% of rows with no occupancy", "buildings not in the lookup"],
         part_c=["intervals", "imputed occupancies", "total kwh", "building type with the highest mean kwh", "campus with the highest total kwh", "% of readings that are High"],
         by="timestamp, then interval_id, as text")
