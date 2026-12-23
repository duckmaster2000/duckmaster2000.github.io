from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
reading_id,station_id,timestamp,temperature_c,humidity_pct,wind_kmh
R14,S5, 2025-04-10 08:00,2.5,140,
 R12,S2,2025-04-11 01:00,10.3,66.5,22.2
R9,S2,,15.2,,
R20,S2,,7.9,48.4,
R31,S1,2025-05-25 05:00,12 units,66.2,20.3
R51,S4,2025-09-07 10:00,12.6,85.5,
R62,S3,2025-01-11 09:30,27.0,66.8, 
R39,S5,2025-04-06 07:45,28.3,,6.9
R62,S3,2025-01-11 09:30,27.0,66.8, 
"""

LOOKUP = """\
station_id,station_name,zone
S1,Harbour,Coast
S3,Old Town,Centre
S5,Hill Top,Uplands
"""

cleaning(("readings", "readings.csv"), ("stations", "stations.csv"), "reading_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct station IDs", "duplicate copies", "temperatures that are not numbers", "% of rows with no humidity", "rows whose station is not in the lookup"],
         part_c=["readings", "rows with an imputed humidity or wind", "mean temperature in °C", "zone with the highest mean wind", "station_id with the lowest mean humidity", "% of readings that are Windy"],
         by="timestamp, then reading_id, as text")
