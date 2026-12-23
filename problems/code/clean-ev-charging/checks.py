from tables import cleaning

rules(imports=["numpy", "pandas"])

EXAMPLE = """\
session_id,station,connector_type,vehicle_group,energy_kwh,duration_min,session_cost
G40,market garage,Fast,CAR,unknown,96,5.53
G11,  festival site ,  standard ,Van,23.8,30,13.67
G28,Ring Road,  fast ,car,8.0,32,
G22,Market Garage,fast,Car,12 units,58,
G8,Festival Site ,  standard ,Car,31.7,50,
G12,Service Area,Standard , Van,0.8,99,8.42
G47, Festival Site, Fast,Car,,82,7.63
G33 ,  market garage ,Fast ,Van,24.4,39,7.82
G11,  festival site ,  standard ,Van,23.8,30,13.67
"""

LOOKUP = """\
station,city,network_area
Market Garage,Ashford,Urban
Ring Road,Brookton,Suburban
Service Area,Carlow,Highway
"""

cleaning(("charging", "charging.csv"), ("stations", "stations.csv"), "session_id", EXAMPLE, LOOKUP,
         part_a=["rows", "distinct station names", "duplicate copies", "energy values that are not numbers", "% of rows with no session_cost", "stations not in the lookup"],
         part_c=["sessions", "imputed costs", "total energy", "network area with the highest mean energy", "mean kw_average of fast connectors", "% of sessions that are High"])
