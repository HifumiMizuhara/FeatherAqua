import json

def convert_competitor_json(input_path: str, output_path: str):
    with open(input_path, 'r', encoding='utf-8') as f:
        raw = json.load(f)

    # 1. Handle nested data structure
    data = raw.get('data', raw)
    
    events = data.get('events', [])
    converted_events = []
    
    for e in events:
        ev = dict(e)
        extras = dict(ev.get('extras', {}))
        
        # Normalize areaCM2 -> areaCm2 (while keeping areaCM2 for cross-compatibility)
        if 'areaCM2' in extras and 'areaCm2' not in extras:
            extras['areaCm2'] = extras['areaCM2']
            
        ev['extras'] = extras
        converted_events.append(ev)

    # Build standard Featherline FullHRTJson format
    result = {
        "format": raw.get("format", "transmtf-hrt-tracker"),
        "schemaVersion": raw.get("schemaVersion", 1),
        "events": converted_events,
        "labResults": data.get("labResults", []),
        "gelProducts": data.get("gelProducts", []),
        "settings": data.get("settings", {})
    }

    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(result, f, indent=2, ensure_ascii=False)
        
    print(f"Successfully converted {len(converted_events)} events.")
    print(f"Saved to: {output_path}")

if __name__ == '__main__':
    convert_competitor_json('sample.json', 'sample_converted.json')
