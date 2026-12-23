"""Makes the data files of the pandas problems: <id>/files (what the visitor is given) and <id>/hidden (what else the
tests use). Everything in them is made up. The same seeds always give the same files.

    python3 problems/code/make_tables.py            write them all again
"""

import csv
import io
import random
import sys
from pathlib import Path

HERE = Path(__file__).parent


# ---------------------------------------------------------------------------------------- the kinds of column
def ident(prefix):
    return {"kind": "id", "prefix": prefix}


def pick(values, blank=0.0, messy=True):
    return {"kind": "pick", "values": values, "blank": blank, "messy": messy}


def ref_id(prefix, n):
    return {"kind": "ref", "prefix": prefix, "n": n, "blank": 0.0}


def num(make, blank=0.03, bad=0.03, out=()):
    """make(rng, row) -> text.  out: values that the cleaning should refuse, used now and then."""
    return {"kind": "num", "make": make, "blank": blank, "bad": bad, "out": list(out)}


def when(blank=0.0, clock=True):
    return {"kind": "when", "blank": blank, "clock": clock}


BAD = ["N/A", "abc", "--", "unknown", "ten", "12 units", "?"]


def money(low, high):
    return lambda r, row: f"{r.uniform(low, high):.2f}"


def whole(low, high):
    return lambda r, row: str(r.randint(low, high))


def bell(mean, sd, low=0.1, digits=1):
    return lambda r, row: f"{max(low, r.gauss(mean, sd)):.{digits}f}"


def messy(r, v):
    return r.choice([v, v, v, v.lower(), v.upper(), " " + v, v + " ", "  " + v.lower() + " "])


def make(problem, seed, n, edges=(), tidy=False):
    """A raw table: n rows, the edge rows, and copies of some rows with the same ID."""
    r = random.Random(seed)
    cols = problem["columns"]
    key = next(c for c, k in cols.items() if k["kind"] == "id")
    ids = r.sample(range(1, 4 * (n + len(edges)) + 40), n + len(edges))

    def one(i, clean, small=False):
        row = {}
        more = 2.5 if small else 1
        for c, k in cols.items():
            kind = k["kind"]
            blank = not clean and r.random() < k.get("blank", 0) * more
            if kind == "id":
                v = f"{k['prefix']}{ids[i]}"
                v = v if clean or r.random() > 0.1 else r.choice([" " + v, v + " "])
            elif blank:
                v = r.choice(["", "", "", " "])
            elif kind == "pick":
                v = r.choice(k["values"])
                v = messy(r, v) if k["messy"] else v
            elif kind == "ref":
                v = f"{k['prefix']}{r.randint(1, k['n'])}"
                v = v if clean or r.random() > 0.1 else v + " "
            elif kind == "when":
                v = f"2025-{r.randint(1, 9):02d}-{r.randint(1, 28):02d}" + (f" {r.randint(0, 23):02d}:{r.choice(['00', '15', '30', '45'])}" if k["clock"] else "")
                v = v if clean or r.random() > 0.1 else " " + v
            else:
                x = r.random()
                if not clean and x < k["bad"] * more:
                    v = r.choice(BAD)
                elif not clean and k["out"] and x < (k["bad"] + 0.03) * more:
                    v = r.choice(k["out"])
                else:
                    v = k["make"](r, row)
            row[c] = v
        group, value, silent = problem["silent"]
        if row[group].strip().lower() == value.lower():
            if clean:
                return one(i, clean)
            row[silent] = r.choice(["", "", "n/a"])
        return row

    rows = [one(i, False, tidy) for i in range(n)]
    for j, edge in enumerate(edges):
        rows.append({**one(n + j, True), **edge})
    at_a_limit = [id(row) for row in rows[n:]]
    r.shuffle(rows)
    # Copies: the first is the one that counts, whatever is in the later ones, and even when it is no good itself.
    first = list(cols)[-1] if tidy else problem["must"]
    for j in range(max(1, n // 12)):
        at = r.choice([i for i, row in enumerate(rows) if id(row) not in at_a_limit])
        again = dict(rows[at])
        other = one(r.randrange(n), True)
        if j % 3 == 1:
            again = {**other, key: rows[at][key]}
        elif j % 3 == 2:
            again = {**other, key: rows[at][key].strip() + " "}
            rows[at] = {**rows[at], first: "abc"}
        rows.insert(r.randint(at + 1, len(rows)), again)
    return rows


def text(rows):
    out = io.StringIO()
    w = csv.DictWriter(out, list(rows[0]), lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    return out.getvalue()


def lookup(header, rows):
    return [dict(zip(header, row)) for row in rows]


# --------------------------------------------------------------------------------------------- the problems
# silent: (group column, value, column): that group never has a usable value there, so its median doesn't exist.
# must: a column whose bad values remove the row.  edges: rows at every limit; the rest of such a row is fine.
PROBLEMS = {
    "clean-retail-orders": {
        "main": "order_lines.csv", "look": "products.csv",
        "lookup": lookup(["product", "department"], [
            ("Desk Lamp", "Home"), ("Usb Cable", "Accessories"), ("Wireless Mouse", "Accessories"), ("Water Bottle", "Outdoors"),
            ("Notebook", "Stationery"), ("Bluetooth Speaker", "Audio"), ("Yoga Mat", "Outdoors"), ("Coffee Mug", "Home")]),
        "columns": {
            "line_id": ident("L"), "order_id": ref_id("O", 60),
            "product": pick(["Desk Lamp", "Usb Cable", "Wireless Mouse", "Water Bottle", "Notebook", "Bluetooth Speaker", "Yoga Mat", "Coffee Mug", "Travel Pillow", "Garden Hose"]),
            "category": pick(["Electronics", "Home", "Sports", "Office", "Clearance"], blank=0.06),
            "quantity": num(whole(1, 12), out=["0", "-2", "250"]),
            "unit_price": num(money(3, 90), blank=0.05, out=["-5.00"]),
            "discount": num(lambda r, row: r.choice(["0", "0.05", "0.1", "0.15", "0.2", "0.25", "0.3"]), blank=0.15, out=["1.5", "-0.1"])},
        "silent": ("category", "Clearance", "discount"), "must": "quantity",
        "edges": [{"quantity": "100"}, {"quantity": "101"}, {"quantity": "1"}, {"quantity": "0"}, {"unit_price": "0"}, {"unit_price": "-0.01"},
                  {"discount": "0"}, {"discount": "1"}, {"discount": "1.01"}, {"discount": "-0.01"}, {"discount": "0.2"}, {"discount": "0.21"},
                  {"discount": "abc", "category": " HOME"}, {"discount": "", "category": "clearance"}, {"discount": "", "category": "  "}, {"quantity": ""}, {"unit_price": ""}]},
    "clean-weather-readings": {
        "main": "readings.csv", "look": "stations.csv",
        "lookup": lookup(["station_id", "station_name", "zone"], [
            ("S1", "Harbour", "Coast"), ("S2", "Lighthouse", "Coast"), ("S3", "Old Town", "Centre"), ("S4", "Station Square", "Centre"),
            ("S5", "Hill Top", "Uplands"), ("S6", "Reservoir", "Uplands")]),
        "columns": {
            "reading_id": ident("R"), "station_id": ref_id("S", 8), "timestamp": when(blank=0.03),
            "temperature_c": num(bell(14, 8, -20), blank=0.04, out=["-80", "75.5"]),
            "humidity_pct": num(bell(62, 14, 5), blank=0.12, out=["140", "-3"]),
            "wind_kmh": num(bell(13, 9, 0), blank=0.12, out=["-4"])},
        "silent": ("station_id", "S8", "humidity_pct"), "must": "temperature_c",
        "edges": [{"temperature_c": "-60"}, {"temperature_c": "-60.1"}, {"temperature_c": "60"}, {"temperature_c": "60.1"}, {"temperature_c": ""},
                  {"humidity_pct": "0"}, {"humidity_pct": "100"}, {"humidity_pct": "-0.1"}, {"humidity_pct": "100.1"}, {"humidity_pct": "abc", "wind_kmh": ""},
                  {"wind_kmh": "0"}, {"wind_kmh": "-0.1"}, {"wind_kmh": "4.9"}, {"wind_kmh": "5"}, {"wind_kmh": "19.9"}, {"wind_kmh": "20"},
                  {"timestamp": ""}, {"timestamp": "  "}, {"timestamp": "2025-05-05 12:00"}, {"timestamp": "2025-05-05 12:00"}, {"timestamp": "2025-05-05 12:00"}, {"timestamp": " 2025-05-05 12:00"}, {"timestamp": "2025-05-05 12:00 "}, {"station_id": "S8", "humidity_pct": ""}]},
    "clean-food-deliveries": {
        "main": "deliveries.csv", "look": "restaurants.csv",
        "lookup": lookup(["restaurant", "cuisine", "service_zone"], [
            ("Golden Wok", "Chinese", "North"), ("Pizza Corner", "Italian", "Centre"), ("Taco Stand", "Mexican", "South"), ("Curry House", "Indian", "Centre"),
            ("Noodle Bar", "Chinese", "South"), ("Green Bowl", "Salads", "North")]),
        "columns": {
            "delivery_id": ident("D"),
            "restaurant": pick(["Golden Wok", "Pizza Corner", "Taco Stand", "Curry House", "Noodle Bar", "Green Bowl", "Night Kitchen", "Burger Van"]),
            "customer_type": pick(["Member", "Guest", "Business", "Trial"]),
            "distance_km": num(bell(4.5, 2, 0.4), out=["0", "-1.5"]),
            "duration_min": num(bell(33, 13, 6, 0), out=["0", "-10", "600"]),
            "delivery_fee": num(money(1, 9), blank=0.12, out=["-2.00"]),
            "tip": num(money(0, 8), blank=0.2, out=["-1.00"])},
        "silent": ("customer_type", "Trial", "delivery_fee"), "must": "duration_min",
        "edges": [{"distance_km": "0"}, {"distance_km": "0.1"}, {"distance_km": ""}, {"duration_min": "0"}, {"duration_min": "1"}, {"duration_min": "240"}, {"duration_min": "241"}, {"duration_min": ""},
                  {"duration_min": "20"}, {"duration_min": "20.5"}, {"duration_min": "45"}, {"duration_min": "45.5"}, {"delivery_fee": "0"}, {"delivery_fee": "-0.01"}, {"tip": "0"}, {"tip": "-0.01"},
                  {"tip": "none"}, {"tip": ""}, {"delivery_fee": "free", "customer_type": "MEMBER "}, {"delivery_fee": "", "customer_type": "trial"}]},
    "clean-energy-meters": {
        "main": "meter_readings.csv", "look": "buildings.csv",
        "lookup": lookup(["building", "building_type", "campus"], [
            ("Main Library", "Library", "North"), ("Science Hall", "Laboratory", "North"), ("Sports Centre", "Leisure", "South"), ("Music School", "Teaching", "South"),
            ("East Tower", "Office", "City"), ("Physics Annex", "Laboratory", "City")]),
        "columns": {
            "interval_id": ident("I"),
            "building": pick(["Main Library", "Science Hall", "Sports Centre", "Music School", "East Tower", "Physics Annex", "Boat House", "Greenhouse"]),
            "timestamp": when(blank=0.03),
            "kwh": num(bell(34, 20, 0.5), out=["-3", "900"]),
            "occupancy": num(whole(0, 180), blank=0.14, out=["-1", "9000"]),
            "meter_status": pick(["Ok", "Estimated", "Check"])},
        "silent": ("building", "Boat House", "occupancy"), "must": "kwh",
        "edges": [{"kwh": "0"}, {"kwh": "-0.1"}, {"kwh": "500"}, {"kwh": "500.1"}, {"kwh": ""}, {"kwh": "9.9"}, {"kwh": "10"}, {"kwh": "49.9"}, {"kwh": "50"},
                  {"occupancy": "0"}, {"occupancy": "0", "kwh": "0"}, {"occupancy": "-1"}, {"occupancy": "5000"}, {"occupancy": "5001"}, {"occupancy": "abc", "building": " science hall"}, {"occupancy": "", "building": "BOAT HOUSE"},
                  {"timestamp": ""}, {"timestamp": " "}, {"timestamp": "2025-05-05 12:00"}, {"timestamp": "2025-05-05 12:00"}, {"timestamp": "2025-05-05 12:00"}, {"timestamp": " 2025-05-05 12:00"}, {"timestamp": "2025-05-05 12:00 "}]},
    "clean-web-sessions": {
        "main": "sessions.csv", "look": "pages.csv",
        "lookup": lookup(["landing_page", "page_group"], [
            ("Home", "Main"), ("Pricing", "Main"), ("Summer Sale", "Campaign"), ("Gift Guide", "Campaign"), ("Help Centre", "Support"), ("Contact Us", "Support")]),
        "columns": {
            "session_id": ident("W"), "visitor_id": {**ref_id("V", 70), "blank": 0.04},
            "landing_page": pick(["Home", "Pricing", "Summer Sale", "Gift Guide", "Help Centre", "Contact Us", "Old Blog", "Careers"]),
            "device": pick(["Desktop", "Mobile", "Tablet", "Tv"], blank=0.08),
            "duration_sec": num(lambda r, row: str(max(4, round(r.expovariate(1 / 190)))), out=["0", "-30"]),
            "pages_viewed": num(whole(1, 14), blank=0.02, out=["0"]),
            "converted": num(lambda r, row: r.choice(["0", "0", "0", "1"]), blank=0.02, bad=0.01, out=["2"]),
            "revenue": num(lambda r, row: f"{r.uniform(12, 160):.2f}" if row["converted"].strip() == "1" else f"{r.choice([0, 0, r.uniform(0.05, 1.5)]):.2f}", blank=0.12, out=["-9.99"])},
        "silent": ("device", "Tv", "revenue"), "must": "duration_sec",
        "edges": [{"visitor_id": ""}, {"visitor_id": "  "}, {"duration_sec": "0"}, {"duration_sec": "0.5"}, {"duration_sec": ""}, {"duration_sec": "59"}, {"duration_sec": "60"}, {"duration_sec": "299"}, {"duration_sec": "300"},
                  {"pages_viewed": "0"}, {"pages_viewed": "1"}, {"pages_viewed": ""}, {"converted": ""}, {"converted": "2"}, {"converted": "yes"}, {"revenue": "0"}, {"revenue": "-0.01"},
                  {"revenue": "", "device": "mobile", "converted": "1"}, {"revenue": "", "device": "Mobile ", "converted": "0"}, {"revenue": "n/a", "device": "tv", "converted": "1"}, {"revenue": "", "device": "", "converted": "1"}, {"device": " "}]},
    "clean-parcel-shipments": {
        "main": "shipments.csv", "look": "depots.csv",
        "lookup": lookup(["depot", "region", "depot_type"], [
            ("River Park", "West", "Hub"), ("Mill Road", "West", "Local"), ("Airport", "East", "Hub"), ("Dock Street", "East", "Local"), ("North Gate", "North", "Hub"), ("Castle Yard", "North", "Local")]),
        "columns": {
            "shipment_id": ident("P"),
            "depot": pick(["River Park", "Mill Road", "Airport", "Dock Street", "North Gate", "Castle Yard", "Temporary Site", "Old Depot"]),
            "service": pick(["Standard", "Express", "Economy", "Freight"]),
            "weight_kg": num(bell(6, 5, 0.2), out=["0", "-1"]),
            "promised_days": num(whole(1, 7), blank=0.02, out=["0"]),
            "actual_days": num(whole(1, 9), out=["0", "-2", "365"]),
            "shipping_cost": num(money(3, 40), blank=0.14, out=["-4.50"])},
        "silent": ("service", "Freight", "shipping_cost"), "must": "actual_days",
        "edges": [{"weight_kg": "0"}, {"weight_kg": "0.1"}, {"weight_kg": ""}, {"weight_kg": "2"}, {"weight_kg": "2.1"}, {"weight_kg": "10"}, {"weight_kg": "10.1"}, {"promised_days": "0"}, {"promised_days": ""}, {"promised_days": "0.5"},
                  {"actual_days": "0"}, {"actual_days": "0.5"}, {"actual_days": ""}, {"actual_days": "90"}, {"actual_days": "91"}, {"promised_days": "3", "actual_days": "3"}, {"promised_days": "3", "actual_days": "4"},
                  {"shipping_cost": "0"}, {"shipping_cost": "-0.01"}, {"shipping_cost": "", "service": "EXPRESS"}, {"shipping_cost": "?", "service": " freight"}]},
    "clean-clinic-appointments": {
        "main": "appointments.csv", "look": "clinics.csv",
        "lookup": lookup(["clinic", "region", "clinic_type"], [
            ("Oak Street", "North", "General"), ("Hillside", "North", "Dental"), ("Bay View", "South", "General"), ("Park Lane", "South", "Eye"), ("Bridge House", "East", "General"), ("Mill Pond", "East", "Dental")]),
        "columns": {
            "appointment_id": ident("A"),
            "clinic": pick(["Oak Street", "Hillside", "Bay View", "Park Lane", "Bridge House", "Mill Pond", "Mobile Unit", "New Annex"]),
            "patient_group": pick(["Adult", "Child", "Senior"], blank=0.04),
            "visit_type": pick(["Consultation", "Checkup", "Procedure", "Vaccination"]),
            "wait_minutes": num(lambda r, row: str(round(r.expovariate(1 / 28))), out=["-5", "1000"]),
            "appointment_status": pick(["Completed", "Completed", "Cancelled", "No Show"], blank=0.08),
            "charge": num(money(20, 180), blank=0.13, out=["-20.00"])},
        "silent": ("visit_type", "Vaccination", "charge"), "must": "wait_minutes",
        "edges": [{"patient_group": ""}, {"patient_group": " "}, {"wait_minutes": ""}, {"wait_minutes": "0"}, {"wait_minutes": "-1"}, {"wait_minutes": "600"}, {"wait_minutes": "601"}, {"wait_minutes": "14"}, {"wait_minutes": "15"}, {"wait_minutes": "44"}, {"wait_minutes": "45"},
                  {"charge": "0"}, {"charge": "-0.01"}, {"charge": "", "visit_type": " CHECKUP"}, {"charge": "tbd", "visit_type": "Vaccination"}, {"appointment_status": ""}, {"appointment_status": "  "}, {"appointment_status": "CANCELLED "}]},
    "clean-housing-sales": {
        "main": "sales.csv", "look": "neighborhoods.csv",
        "lookup": lookup(["neighborhood", "planning_zone", "borough"], [
            ("Riverside", "Zone A", "East"), ("Elm Grove", "Zone A", "West"), ("Market Hill", "Zone B", "East"), ("Kings Park", "Zone B", "North"), ("Station Quarter", "Zone C", "North"), ("Orchard End", "Zone C", "West")]),
        "columns": {
            "sale_id": ident("H"),
            "neighborhood": pick(["Riverside", "Elm Grove", "Market Hill", "Kings Park", "Station Quarter", "Orchard End", "New Harbour", "Canal Side"]),
            "property_type": pick(["House", "Apartment", "Townhouse", "Cabin"]),
            "sale_price": num(lambda r, row: str(round(max(90, r.gauss(470, 190))) * 1000), out=["0", "-100000"]),
            "bedrooms": num(whole(1, 6), blank=0.05, out=["45", "-1"]),
            "floor_area_sqft": num(lambda r, row: str(max(380, round(r.gauss(1500, 450)))), out=["0"]),
            "lot_area_sqft": num(lambda r, row: str(max(500, round(r.gauss(4200, 1600)))), blank=0.14, out=["0", "-50"]),
            "sale_year": num(whole(1995, 2025), blank=0.02, out=["1066", "20244"])},
        "silent": ("property_type", "Cabin", "lot_area_sqft"), "must": "sale_price",
        "edges": [{"sale_price": "0"}, {"sale_price": "1"}, {"sale_price": ""}, {"sale_price": "299999"}, {"sale_price": "300000"}, {"sale_price": "699999"}, {"sale_price": "700000"}, {"floor_area_sqft": "0"}, {"floor_area_sqft": "1"}, {"floor_area_sqft": ""},
                  {"sale_year": ""}, {"sale_year": "1899"}, {"sale_year": "1900"}, {"sale_year": "2100"}, {"sale_year": "2101"}, {"bedrooms": ""}, {"bedrooms": "studio"}, {"bedrooms": "0"}, {"bedrooms": "-1"}, {"bedrooms": "20"}, {"bedrooms": "21"},
                  {"lot_area_sqft": "0"}, {"lot_area_sqft": "1"}, {"lot_area_sqft": "", "property_type": "HOUSE "}, {"lot_area_sqft": "n/a", "property_type": "cabin"}]},
    "clean-transit-taps": {
        "main": "tap_events.csv", "look": "stations.csv",
        "lookup": lookup(["station", "district", "station_type"], [
            ("Central", "Downtown", "Metro"), ("City Hall", "Downtown", "Metro"), ("Harbour Front", "Waterside", "Ferry"), ("Museum", "Waterside", "Tram"), ("Lake Road", "Suburbs", "Tram"), ("West End", "Suburbs", "Bus")]),
        "columns": {
            "event_id": ident("E"),
            "station": pick(["Central", "City Hall", "Harbour Front", "Museum", "Lake Road", "West End", "Pop Up Stop", "Depot Gate"]),
            "route_code": ref_id("T", 9),
            "rider_category": pick(["Member", "Adult", "Student", "Staff"], blank=0.07),
            "passengers": num(lambda r, row: str(r.choice([1, 1, 1, 1, 2, 2, 3, 4, 5, 6, 8])), out=["0", "-1", "999"]),
            "fare": num(money(1, 14), blank=0.13, out=["-2.50"]),
            "event_time": when(blank=0.03)},
        "silent": ("rider_category", "Staff", "fare"), "must": "passengers",
        "edges": [{"passengers": "0"}, {"passengers": "1"}, {"passengers": ""}, {"passengers": "2"}, {"passengers": "4"}, {"passengers": "5"}, {"passengers": "500"}, {"passengers": "501"}, {"fare": "0"}, {"fare": "-0.01"},
                  {"fare": "", "rider_category": "MEMBER"}, {"fare": "free", "rider_category": "staff"}, {"fare": "", "rider_category": " "}, {"rider_category": ""}, {"event_time": ""}, {"event_time": " "},
                  {"event_time": "2025-05-05 12:00"}, {"event_time": "2025-05-05 12:00"}, {"event_time": "2025-05-05 12:00"}, {"event_time": " 2025-05-05 12:00"}, {"event_time": "2025-05-05 12:00 "}]},
    "clean-course-activity": {
        "main": "activity.csv", "look": "courses.csv",
        "lookup": lookup(["course", "subject_area", "difficulty"], [
            ("Intro To Python", "Computing", "Beginner"), ("Data Structures", "Computing", "Intermediate"), ("Linear Algebra", "Mathematics", "Intermediate"), ("Number Theory", "Mathematics", "Advanced"),
            ("Creative Writing", "Humanities", "Beginner"), ("World History", "Humanities", "Beginner")]),
        "columns": {
            "activity_id": ident("C"), "learner_id": {**ref_id("U", 45), "blank": 0.04},
            "course": pick(["Intro To Python", "Data Structures", "Linear Algebra", "Number Theory", "Creative Writing", "World History", "Pilot Course", "Guest Lectures"]),
            "activity_type": pick(["Video", "Quiz", "Reading", "Live"]),
            "watch_minutes": num(lambda r, row: str(max(1, round(r.expovariate(1 / 32)))), out=["0", "-3", "5000"]),
            "completion_pct": num(lambda r, row: r.choice(["100", str(r.randint(5, 99)), str(r.randint(40, 100))]), blank=0.13, out=["120", "-5"]),
            "device": pick(["Laptop", "Phone", "Tablet"], blank=0.08)},
        "silent": ("activity_type", "Live", "completion_pct"), "must": "watch_minutes",
        "edges": [{"learner_id": ""}, {"learner_id": " "}, {"watch_minutes": "0"}, {"watch_minutes": "0.5"}, {"watch_minutes": ""}, {"watch_minutes": "1000"}, {"watch_minutes": "1001"}, {"watch_minutes": "9.9"}, {"watch_minutes": "10"}, {"watch_minutes": "44.9"}, {"watch_minutes": "45"},
                  {"completion_pct": "0"}, {"completion_pct": "-1"}, {"completion_pct": "100"}, {"completion_pct": "101"}, {"completion_pct": "90"}, {"completion_pct": "89.9"}, {"completion_pct": "", "activity_type": "VIDEO"}, {"completion_pct": "done", "activity_type": " live"},
                  {"device": ""}, {"device": "  "}]},
    "clean-ev-charging": {
        "main": "charging.csv", "look": "stations.csv",
        "lookup": lookup(["station", "city", "network_area"], [
            ("Market Garage", "Ashford", "Urban"), ("Town Hall", "Ashford", "Urban"), ("Ring Road", "Brookton", "Suburban"), ("Retail Park", "Brookton", "Suburban"), ("Service Area", "Carlow", "Highway"), ("Hill Farm", "Carlow", "Rural")]),
        "columns": {
            "session_id": ident("G"),
            "station": pick(["Market Garage", "Town Hall", "Ring Road", "Retail Park", "Service Area", "Hill Farm", "Festival Site", "Test Bay"]),
            "connector_type": pick(["Fast", "Standard", "Rapid", "Legacy"]),
            "vehicle_group": pick(["Car", "Van", "Taxi"]),
            "energy_kwh": num(bell(22, 11, 0.8), out=["0", "-4"]),
            "duration_min": num(lambda r, row: str(max(6, round(r.gauss(70, 35)))), out=["0", "3000"]),
            "session_cost": num(money(2, 25), blank=0.14, out=["-3.00"])},
        "silent": ("connector_type", "Legacy", "session_cost"), "must": "energy_kwh",
        "edges": [{"energy_kwh": "0"}, {"energy_kwh": "0.1"}, {"energy_kwh": ""}, {"energy_kwh": "9.9"}, {"energy_kwh": "10"}, {"energy_kwh": "29.9"}, {"energy_kwh": "30"}, {"duration_min": "0"}, {"duration_min": "0.5"}, {"duration_min": ""}, {"duration_min": "1440"}, {"duration_min": "1441"},
                  {"session_cost": "0"}, {"session_cost": "-0.01"}, {"session_cost": "", "connector_type": "FAST "}, {"session_cost": "free", "connector_type": "legacy"}]},
    "clean-match-statistics": {
        "main": "matches.csv", "look": "teams.csv",
        "lookup": lookup(["team", "city", "conference"], [
            ("River Hawks", "Ashford", "East"), ("Iron Bears", "Brookton", "East"), ("Blue Comets", "Carlow", "West"), ("Red Foxes", "Dunmore", "West"), ("Silver Owls", "Elmwood", "North"), ("Storm", "Fairview", "North")]),
        "columns": {
            "match_id": ident("M"),
            "home_team": pick(["River Hawks", "Iron Bears", "Blue Comets", "Red Foxes", "Silver Owls", "Storm", "Guest Eleven", "Old Boys"]),
            "away_team": pick(["River Hawks", "Iron Bears", "Blue Comets", "Red Foxes", "Silver Owls", "Storm", "Guest Eleven", "Academy"]),
            "competition": pick(["League", "Cup", "Friendly", "Charity"]),
            "home_score": num(whole(0, 5), out=["-1"]),
            "away_score": num(whole(0, 4), out=["-2"]),
            "attendance": num(lambda r, row: str(max(150, round(r.gauss(5200, 2300)))), blank=0.14, out=["-100"]),
            "match_date": when(blank=0.03, clock=False)},
        "silent": ("competition", "Charity", "attendance"), "must": "home_score",
        "edges": [{"home_score": "0", "away_score": "0"}, {"home_score": "-1"}, {"home_score": ""}, {"away_score": "-1"}, {"away_score": ""}, {"away_score": "two"}, {"home_score": "3", "away_score": "3"}, {"home_score": "2", "away_score": "1"}, {"home_score": "1", "away_score": "2"},
                  {"attendance": "0"}, {"attendance": "-1"}, {"attendance": "", "competition": "CUP"}, {"attendance": "sold out", "competition": " charity"}, {"match_date": ""}, {"match_date": " "}, {"match_date": "2025-05-05"}, {"match_date": "2025-05-05"}, {"match_date": "2025-05-05"}, {"match_date": " 2025-05-05"}, {"match_date": "2025-05-05 "},
                  {"home_team": " storm", "away_team": "GUEST ELEVEN"}, {"home_team": "old boys", "away_team": "Academy"}]},
}


def main():
    for k, (name, p) in enumerate(PROBLEMS.items()):
        for folder, seed, n, edges in (("files", 100 + k, 150, ()), ("hidden", 200 + k, 220, p["edges"])):
            to = HERE / name / folder
            to.mkdir(parents=True, exist_ok=True)
            (to / p["main"]).write_text(text(make(p, seed, n, edges)), encoding="utf-8")
            (to / p["look"]).write_text(text(p["lookup"]), encoding="utf-8")
    print(f"{len(PROBLEMS)} problems written")


if __name__ == "__main__":
    sys.exit(main())
