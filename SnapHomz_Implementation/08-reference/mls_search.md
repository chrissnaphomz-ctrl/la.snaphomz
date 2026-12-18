MLS Search API (legacy)

---
updatedAt: 2026-09-15T19:52:12.000Z
agentTools:
  projectIndex: https://developer.realestateapi.com/llms.txt
---

# MLS Search API (legacy)

Find a list of property listings on-the-market that fit your specific criteria.

# OpenAPI definition

```json
{
  "openapi": "3.1.0",
  "info": {
    "title": "mls-apis",
    "version": "1.0"
  },
  "servers": [
    {
      "url": "https://api.realestateapi.com"
    }
  ],
  "components": {
    "securitySchemes": {
      "sec0": {
        "type": "apiKey",
        "in": "header",
        "name": "x-api-key"
      }
    }
  },
  "security": [
    {
      "sec0": []
    }
  ],
  "paths": {
    "/v2/MLSSearch": {
      "post": {
        "summary": "MLS Search API (legacy)",
        "description": "Find a list of property listings on-the-market that fit your specific criteria.",
        "operationId": "mls-search-api",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "properties": {
                  "count": {
                    "type": "boolean",
                    "description": "Enable \"count\" mode to only receive the number of results (\"resultCount\") matching your input payload, not the actual listing records. Default: false"
                  },
                  "size": {
                    "type": "integer",
                    "description": "Specify the number of results you'd like returned in your MLS Search API Call. Values of 1-250 accepted for record pulling mode (default). Values of 1-10,000 accepted for \"ids_only\": true mode.",
                    "format": "int32"
                  },
                  "resultIndex": {
                    "type": "integer",
                    "description": "\"resultIndex\" is your pagination parameter for MLS Search API. Each API call will a resultIndex value in the response you can use to fetch subsequent pages by adding it and its value in the input of the next request with the same query as before.",
                    "format": "int32"
                  },
                  "listing_ids_only": {
                    "type": "boolean",
                    "description": "return a list of all the listing IDs, with which you can hit MLS Detail (or MLS Detail Bulk) with to get additional info (max of 10,000 listing IDs per request)"
                  },
                  "ids_only": {
                    "type": "boolean",
                    "description": "Receive an array of RealEstateAPI unique \"ID\"s to assist with calling Property Detail or Property Detail Bulk API as your Step 2 to get public record data for your listing. Max size with ids_only mode is 10,000"
                  },
                  "include_photos": {
                    "type": "boolean",
                    "description": "return full list of photos for each MLS Search response object, without having to call MLS Detail for each"
                  },
                  "latest_only": {
                    "type": "boolean",
                    "description": "use along with \"active\": true to eliminate closed listings still showing as active issue"
                  },
                  "sort": {
                    "type": "object",
                    "description": "for info on what is sortable: https://developer.realestateapi.com/reference/step-3-set-modes-search-settings#sort",
                    "properties": {
                      "bathrooms": {
                        "type": "string"
                      },
                      "bedrooms": {
                        "type": "string"
                      },
                      "contract_date": {
                        "type": "string"
                      },
                      "listing_date": {
                        "type": "string"
                      },
                      "listing_price": {
                        "type": "string"
                      },
                      "living_area": {
                        "type": "string"
                      },
                      "lot_size": {
                        "type": "string"
                      },
                      "modification_timestamp": {
                        "type": "string"
                      },
                      "price_change": {
                        "type": "string"
                      },
                      "sold_date": {
                        "type": "string"
                      },
                      "sold_price": {
                        "type": "string"
                      },
                      "year_built": {
                        "type": "string"
                      }
                    }
                  },
                  "id": {
                    "type": "integer",
                    "format": "int32",
                    "description": "\"id\" + \"radius\" will allow you to do a search radius search around a given property through it's RealEstateAPI ID"
                  },
                  "listing_id": {
                    "type": "integer",
                    "format": "int32"
                  },
                  "mls_number": {
                    "type": "string",
                    "description": "Find a single listing by it's official MLS Number. Check here for a code sample: https://developer.realestateapi.com/reference/mls-number-search"
                  },
                  "address": {
                    "type": "string",
                    "description": "\"address\" can be used instead of \"latitude\"/\"longitude\" for search radius searches. Another use is to find any listing record matching for a specific address across different statuses (a previously sold, current active, etc.)"
                  },
                  "house": {
                    "type": "string"
                  },
                  "unit": {
                    "type": "string"
                  },
                  "unit_type": {
                    "type": "string"
                  },
                  "street": {
                    "type": "string",
                    "description": "Filter for listings on a specific street - works best when combined with \"city\", \"zip\", \"state\", \"county\""
                  },
                  "city": {
                    "type": "string",
                    "description": "Filter for listings in a specific city - required dependency is \"state\" field"
                  },
                  "state": {
                    "type": "string",
                    "description": "Accepts the 2 Character State Code, ALL CAPS. Filter for listings in a specific state - or combine with \"county\", \"city\" or \"street\" to narrow your search."
                  },
                  "zip": {
                    "type": "string",
                    "description": "Filter for listings in a specific zip code or an array of zip codes"
                  },
                  "county": {
                    "type": "string"
                  },
                  "mls_board_code": {
                    "type": "string",
                    "description": "Accepts a single \"string\" value or array of \"string\" values. MLS Board Codes for searching by specific boards can be provided by our team."
                  },
                  "latitude": {
                    "type": "number",
                    "description": "Required dependency fields: \"longitude\", \"radius\"",
                    "format": "float"
                  },
                  "longitude": {
                    "type": "number",
                    "description": "Required dependency fields: \"latitude\", \"radius\"",
                    "format": "float"
                  },
                  "radius": {
                    "type": "number",
                    "description": "Use along with \"latitude\"/\"longitude\" to perform a search radius search around a specific location point with your other MLS Search filters applied. Values between 1-100 miles are accepted.",
                    "format": "float"
                  },
                  "polygon": {
                    "type": "array",
                    "description": "Accepts an array of objects where each object consists of \"lat\"/\"lon\" fields.",
                    "items": {
                      "properties": {
                        "lat": {
                          "type": "number",
                          "format": "float"
                        },
                        "lon": {
                          "type": "number",
                          "format": "float"
                        }
                      },
                      "type": "object"
                    }
                  },
                  "multi_polygon": {
                    "type": "array"
                  },
                  "listing_property_type": {
                    "type": "string",
                    "description": "Check possible values here: https://developer.realestateapi.com/reference/listing-property-type",
                    "enum": [
                      "RENTAL",
                      "MANUFACTURED_IN_PARK",
                      "COMMERCIAL_FOR_LEASE",
                      "FARM",
                      "RESIDENTIAL",
                      "RESIDENTIAL_INCOME",
                      "BUSINESS_OPPORTUNITY",
                      "COMMERCIAL",
                      "LAND",
                      "RESIDENTIAL_LEASE"
                    ]
                  },
                  "property_sub_type": {
                    "type": "string",
                    "description": "Check possible values: https://developer.realestateapi.com/reference/property-sub-types"
                  },
                  "property_type": {
                    "type": "string",
                    "description": "SFR, MFR, LAND, CONDO, MOBILE, OTHER (from Public Record property types)"
                  },
                  "active": {
                    "type": "boolean",
                    "description": "Filter for listings with a status of \"Active\""
                  },
                  "cancelled": {
                    "type": "boolean",
                    "description": "Filter for listings with a status of \"Cancelled\""
                  },
                  "failed": {
                    "type": "boolean",
                    "description": "Filter for listings with a status of \"Failed\""
                  },
                  "pending": {
                    "type": "boolean",
                    "description": "Filter for only pending listings"
                  },
                  "sold": {
                    "type": "boolean",
                    "description": "Please use \"sold_date_min\"/\"sold_date_max\" instead"
                  },
                  "has_photos": {
                    "type": "boolean",
                    "description": "Only return listings that have photos"
                  },
                  "has_pool": {
                    "type": "boolean",
                    "description": "A true/false flag that indicates whether the listed property has a pool"
                  },
                  "has_basement": {
                    "type": "boolean",
                    "description": "A true/false flag that indicates whether the listed property has a basement structure"
                  },
                  "is_city_view": {
                    "type": "boolean",
                    "description": "A true/false flag that indicates whether the listed property has a view of a city landscape"
                  },
                  "is_mountain_view": {
                    "type": "boolean",
                    "description": "A true/false flag that indicates whether the listed property has a view of a mountain"
                  },
                  "is_park_view": {
                    "type": "boolean",
                    "description": "A true/false flag that indicates whether the listed property has a view of a public park"
                  },
                  "is_water_view": {
                    "type": "boolean",
                    "description": "A true/false flag that indicates whether the listed property has a view of a pond, lake, river, or other body of water"
                  },
                  "is_water_front": {
                    "type": "boolean",
                    "description": "A true/false flag that indicates whether the listed property has direct access to a body of water"
                  },
                  "custom_status": {
                    "type": "string"
                  },
                  "status": {
                    "type": "string",
                    "description": "Filter by the statuses of your choice: https://developer.realestateapi.com/reference/current-status-searches"
                  },
                  "listing_agent_email": {
                    "type": "string",
                    "description": "See examples of how to call for listings by listing agent email: https://developer.realestateapi.com/reference/search-for-agent-listings-by-email"
                  },
                  "listing_agent_mls_code": {
                    "type": "string"
                  },
                  "listing_agent_phone": {
                    "type": "string"
                  },
                  "selling_agent_email": {
                    "type": "string",
                    "description": "See examples of how to call for listings by selling agent email: https://developer.realestateapi.com/reference/search-for-agent-listings-by-email"
                  },
                  "selling_agent_mls_code": {
                    "type": "string"
                  },
                  "selling_agent_phone": {
                    "type": "string"
                  },
                  "listing_office_email": {
                    "type": "string",
                    "description": ""
                  },
                  "listing_office_mls_code": {
                    "type": "string",
                    "description": ""
                  },
                  "listing_office_name": {
                    "type": "string",
                    "description": ""
                  },
                  "listing_office_phone": {
                    "type": "string"
                  },
                  "selling_office_email": {
                    "type": "string",
                    "description": ""
                  },
                  "selling_office_mls_code": {
                    "type": "string",
                    "description": ""
                  },
                  "selling_office_name": {
                    "type": "string",
                    "description": ""
                  },
                  "selling_office_phone": {
                    "type": "string",
                    "description": ""
                  },
                  "mls_type": {
                    "type": "string"
                  },
                  "bathrooms": {
                    "type": "integer",
                    "description": "Exact value bathroom count search param. Do NOT use along with \"bathrooms_min\"/\"bathrooms_max\"",
                    "format": "int32"
                  },
                  "bathrooms_min": {
                    "type": "integer",
                    "description": "Use along with \"bathrooms_max\" to search for listings with a range of bathrooms falling between your min & max",
                    "format": "int32"
                  },
                  "bathrooms_max": {
                    "type": "integer",
                    "description": "Use along with \"bathrooms_min\" to search for listings with a range of bathrooms falling between your min & max",
                    "format": "int32"
                  },
                  "bedrooms": {
                    "type": "integer",
                    "description": "Exact value bedroom count search param. Do NOT use along with \"bedrooms_min\"/\"bedrooms_max\"",
                    "format": "int32"
                  },
                  "bedrooms_min": {
                    "type": "integer",
                    "description": "Use along with \"bedrooms_max\" to search for listings with a range of bedrooms falling between your min & max",
                    "format": "int32"
                  },
                  "bedrooms_max": {
                    "type": "integer",
                    "description": "Use along with \"bedrooms_min\" to search for listings with a range of bathrooms falling between your min & max",
                    "format": "int32"
                  },
                  "days_on_market_min": {
                    "type": "integer",
                    "description": "Use along with \"days_on_market_max\" to search for listings with that have been on-market for the number of days falling between your min & max",
                    "format": "int32"
                  },
                  "days_on_market_max": {
                    "type": "integer",
                    "description": "Use along with \"days_on_market_min\" to search for listings with that have been on-market for the number of days falling between your min & max",
                    "format": "int32"
                  },
                  "listing_price_min": {
                    "type": "integer",
                    "description": "Use along with \"listing_price_max\" to search for listings with a current listing price range between your min & max",
                    "format": "int32"
                  },
                  "listing_price_max": {
                    "type": "integer",
                    "description": "Use along with \"listing_price_min\" to search for listings with a current listing price range between your min & max",
                    "format": "int32"
                  },
                  "living_area": {
                    "type": "integer",
                    "description": "Exact value living square feet search param. Do NOT use along with \"living_area_min\"/\"living_area_max\"",
                    "format": "int32"
                  },
                  "living_area_min": {
                    "type": "integer",
                    "description": "Use along with \"living_area_max\" to search for listings with a living square footage between your min & max",
                    "format": "int32"
                  },
                  "living_area_max": {
                    "type": "integer",
                    "description": "Use along with \"living_area_min\" to search for listings with a living square footage between your min & max",
                    "format": "int32"
                  },
                  "lot_size": {
                    "type": "integer",
                    "description": "Exact value lot square feet search param. Do NOT use along with \"lot_size_min\"/\"lot_size_max\"",
                    "format": "int32"
                  },
                  "lot_size_min": {
                    "type": "integer",
                    "description": "Use along with \"lot_size_max\" to search for listings with a lot square footage between your min & max",
                    "format": "int32"
                  },
                  "lot_size_max": {
                    "type": "integer",
                    "description": "Use along with \"lot_size_min\" to search for listings with a lot square footage between your min & max",
                    "format": "int32"
                  },
                  "price_per_sqft_min": {
                    "type": "integer",
                    "format": "int32"
                  },
                  "price_per_sqft_max": {
                    "type": "integer",
                    "format": "int32"
                  },
                  "sold_price": {
                    "type": "integer",
                    "description": "Exact value sold price search param.",
                    "format": "int32"
                  },
                  "sold_price_min": {
                    "type": "integer"
                  },
                  "sold_price_max": {
                    "type": "integer"
                  },
                  "stories": {
                    "type": "integer",
                    "description": "Exact value stories count search param.",
                    "format": "int32"
                  },
                  "year_built": {
                    "type": "integer",
                    "description": "Exact value year built search param. Useful for getting new construction - year_built: <current-year-value>. Do NOT use along with \"year_built_min\"/\"year_built_max\"",
                    "format": "int32"
                  },
                  "year_built_min": {
                    "type": "integer",
                    "description": "Use along with \"year_built_max\" to search for listings with built in the years between your min & max",
                    "format": "int32"
                  },
                  "year_built_max": {
                    "type": "integer",
                    "description": "Use along with \"year_built_min\" to search for listings with built in the years between your min & max",
                    "format": "int32"
                  },
                  "last_status_change_date_min": {
                    "type": "string",
                    "description": "Check examples here: https://developer.realestateapi.com/reference/listing-status-change-date-searches",
                    "format": "date"
                  },
                  "last_status_change_date_max": {
                    "type": "string",
                    "format": "date"
                  },
                  "listing_date_min": {
                    "type": "string",
                    "description": "YYYY-MM-DD date format",
                    "format": "date"
                  },
                  "listing_date_max": {
                    "type": "string",
                    "description": "YYYY-MM-DD date format",
                    "format": "date"
                  },
                  "listing_contract_date_min": {
                    "type": "string",
                    "format": "date"
                  },
                  "listing_contract_date_max": {
                    "type": "string",
                    "format": "date"
                  },
                  "modification_timestamp_min": {
                    "type": "string",
                    "description": "Filter for any listing changes with the modification timestamp search: https://developer.realestateapi.com/reference/listing-detail-update-searches",
                    "format": "date"
                  },
                  "modification_timestamp_max": {
                    "type": "string",
                    "format": "date"
                  },
                  "price_change_timestamp_min": {
                    "type": "string",
                    "description": "Check examples here: https://developer.realestateapi.com/reference/listing-price-change-date-searches",
                    "format": "date"
                  },
                  "price_change_timestamp_max": {
                    "type": "string",
                    "format": "date"
                  },
                  "sold_date_min": {
                    "type": "string",
                    "description": "Check code sample here: https://developer.realestateapi.com/reference/sold-date-searches",
                    "format": "date"
                  },
                  "sold_date_max": {
                    "type": "string",
                    "format": "date"
                  },
                  "listing_association_fee_min": {
                    "type": "integer"
                  },
                  "listing_association_fee_max": {
                    "type": "integer"
                  },
                  "exclude": {
                    "type": "array",
                    "description": "currently only works with \"listing_property_type\" field, e.g. { exclude: [ {listing_property_type: \"RENTAL\" } ] }",
                    "items": {
                      "properties": {},
                      "type": "object"
                    }
                  },
                  "public_absentee_type": {
                    "type": "boolean",
                    "description": "Filters against the public record data field: \"absentee_owner\" (bool)"
                  },
                  "public_basement": {
                    "type": "boolean"
                  },
                  "public_basement_type": {
                    "type": "string",
                    "enum": [
                      "FINISHED",
                      "UNFINISHED",
                      "PARTIALLY FINISHED",
                      "NO BASEMENT"
                    ]
                  },
                  "public_basement_square_feet_min": {
                    "type": "integer"
                  },
                  "public_basement_square_feet_max": {
                    "type": "integer"
                  },
                  "public_basement_sqft_finished_min": {
                    "type": "integer"
                  },
                  "public_basement_sqft_finished_max": {
                    "type": "integer"
                  },
                  "public_basement_sqft_unfinished_min": {
                    "type": "integer"
                  },
                  "public_basement_sqft_unfinished_max": {
                    "type": "integer"
                  },
                  "public_building_size_min": {
                    "type": "integer"
                  },
                  "public_building_size_max": {
                    "type": "integer"
                  },
                  "public_corporate_owned": {
                    "type": "boolean"
                  },
                  "public_document_type": {
                    "type": "string",
                    "description": "Filters against the County Tax Recorder data field that indicates the deed type of the current owner's mortgage."
                  },
                  "public_document_type_code": {
                    "type": "string",
                    "description": "Filters against the public record deed type code corresponding with the corresponding mortgage document type descriptor: https://developer.realestateapi.com/reference/document-type-codes"
                  },
                  "public_garage": {
                    "type": "boolean"
                  },
                  "public_investor_buyer": {
                    "type": "boolean"
                  },
                  "public_land_use": {
                    "type": "string",
                    "description": "Filters against the County Assessor's classification for the listing parcel's land use. Common values include \"Residential\" and \"Commercial\""
                  },
                  "public_pool": {
                    "type": "boolean"
                  },
                  "public_private_lender": {
                    "type": "boolean"
                  },
                  "public_properties_owned_min": {
                    "type": "integer"
                  },
                  "public_properties_owned_max": {
                    "type": "integer"
                  },
                  "public_property_use": {
                    "type": "string"
                  },
                  "public_property_use_code": {
                    "type": "integer",
                    "description": "Accepts an integer or array of integers of the valid County Assessor classifications for property use that can be found here: https://developer.realestateapi.com/reference/property-use-codes-reference",
                    "format": "int32"
                  },
                  "public_stories_min": {
                    "type": "integer"
                  },
                  "public_stories_max": {
                    "type": "integer"
                  },
                  "public_units_min": {
                    "type": "integer"
                  },
                  "public_units_max": {
                    "type": "integer"
                  },
                  "public_vacant": {
                    "type": "boolean"
                  },
                  "public_years_owned_min": {
                    "type": "integer"
                  },
                  "public_years_owned_max": {
                    "type": "integer"
                  }
                }
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "200",
            "content": {
              "application/json": {
                "examples": {
                  "Result": {
                    "value": "{}"
                  }
                },
                "schema": {
                  "type": "object",
                  "properties": {
                    "listingId": {
                      "type": "integer",
                      "description": "Unique identifier for the MLS listing"
                    },
                    "id": {
                      "type": "string",
                      "description": "Alternative identifier for the listing"
                    },
                    "modificationTimestamp": {
                      "type": "string",
                      "description": "Timestamp of when the listing was last modified"
                    },
                    "listing": {
                      "type": "object",
                      "properties": {
                        "courtesyOf": {
                          "type": "string",
                          "description": "Courtesy information for the listing"
                        },
                        "customStatus": {
                          "type": "string",
                          "description": "Custom status field specific to the MLS board"
                        },
                        "hasPhotos": {
                          "type": "boolean",
                          "description": "Indicates whether the listing has associated photos"
                        },
                        "internetAddressDisplayYN": {
                          "type": "boolean",
                          "description": "Indicates whether the property address can be displayed on the internet"
                        },
                        "isListed": {
                          "type": "boolean",
                          "description": "Indicates if the property is currently listed"
                        },
                        "listingAgentEmailAddress": {
                          "type": "string",
                          "description": "Email address of the listing agent"
                        },
                        "listingContractDate": {
                          "type": "string",
                          "description": "Date when the listing contract was signed"
                        },
                        "listPriceLow": {
                          "type": "integer",
                          "description": "Lower bound of listing price range (if applicable)"
                        },
                        "mlsNumber": {
                          "type": "string",
                          "description": "MLS board-assigned listing number"
                        },
                        "mlsBoardCode": {
                          "type": "string",
                          "description": "Code identifying the specific MLS board"
                        },
                        "pricePerSqFt": {
                          "type": "integer",
                          "description": "Listing price per square foot"
                        },
                        "priceChangeTimestamp": {
                          "type": "string",
                          "description": "Timestamp of the most recent price change"
                        },
                        "publicRemarks": {
                          "type": "string",
                          "description": "Public-facing description and remarks about the listing"
                        },
                        "sellingOfficeName": {
                          "type": "string",
                          "description": "Name of the selling/listing office"
                        },
                        "soldDate": {
                          "type": "string",
                          "description": "Date when the property was sold"
                        },
                        "standardStatus": {
                          "type": "string",
                          "description": "Standardized listing status across all MLS boards"
                        },
                        "url": {
                          "type": "string",
                          "description": "URL to view the listing details"
                        },
                        "address": {
                          "type": "object",
                          "description": "Property address information",
                          "properties": {
                            "city": {
                              "type": "string",
                              "description": "City where the property is located"
                            },
                            "countyOrParish": {
                              "type": "string",
                              "description": "County or parish name"
                            },
                            "stateOrProvince": {
                              "type": "string",
                              "description": "State or province abbreviation"
                            },
                            "unparsedAddress": {
                              "type": "string",
                              "description": "Full address as a single string"
                            },
                            "zipCode": {
                              "type": "string",
                              "description": "ZIP or postal code"
                            }
                          }
                        },
                        "leadTypes": {
                          "type": "object",
                          "properties": {
                            "mlsActive": {
                              "type": "boolean",
                              "description": "Indicates if the listing is currently active on MLS"
                            },
                            "mlsCancelled": {
                              "type": "boolean",
                              "description": "Indicates if the listing has been cancelled"
                            },
                            "mlsDaysOnMarket": {
                              "type": "integer",
                              "description": "Number of days the listing has been on the market"
                            },
                            "mlsFailed": {
                              "type": "boolean",
                              "description": "Indicates if the listing has a failed status"
                            },
                            "mlsHasPhotos": {
                              "type": "boolean",
                              "description": "Indicates whether the listing has photos available"
                            },
                            "mlsLastStatusDate": {
                              "type": "string",
                              "description": "Date when the listing status was last changed"
                            },
                            "mlsListingDate": {
                              "type": "string",
                              "description": "Date when the property was listed on MLS"
                            },
                            "mlsListingPrice": {
                              "type": "integer",
                              "description": "Current MLS listing price in USD"
                            },
                            "mlsPending": {
                              "type": "boolean",
                              "description": "Indicates if the listing is in pending status"
                            },
                            "mlsSold": {
                              "type": "boolean",
                              "description": "Indicates if the listing has been sold"
                            },
                            "mlsStatus": {
                              "type": "string",
                              "description": "Current MLS status of the listing"
                            },
                            "mlsType": {
                              "type": "string",
                              "description": "Type or classification of the MLS listing"
                            }
                          },
                          "description": "MLS listing status and type indicators"
                        },
                        "property": {
                          "type": "object",
                          "properties": {
                            "associationFee": {
                              "type": "integer",
                              "description": "Monthly or periodic HOA/association fee amount"
                            },
                            "bathroomsText": {
                              "type": "string",
                              "description": "Textual description of bathroom count"
                            },
                            "bathroomsTotal": {
                              "type": "integer",
                              "description": "Total number of bathrooms"
                            },
                            "bedroomsTotal": {
                              "type": "integer",
                              "description": "Total number of bedrooms"
                            },
                            "garageSpaces": {
                              "type": "string",
                              "description": "Number or description of garage parking spaces"
                            },
                            "hasBasement": {
                              "type": "boolean",
                              "description": "Indicates whether the property has a basement"
                            },
                            "hasPool": {
                              "type": "boolean",
                              "description": "Indicates whether the property has a swimming pool"
                            },
                            "isCityView": {
                              "type": "boolean",
                              "description": "Indicates whether the property has a city view"
                            },
                            "isMountainView": {
                              "type": "boolean",
                              "description": "Indicates whether the property has a mountain view"
                            },
                            "isParkView": {
                              "type": "boolean",
                              "description": "Indicates whether the property has a park view"
                            },
                            "isWaterfront": {
                              "type": "boolean",
                              "description": "Indicates whether the property is located on the waterfront"
                            },
                            "isWaterview": {
                              "type": "boolean",
                              "description": "Indicates whether the property has a water view"
                            },
                            "latitude": {
                              "type": "integer",
                              "description": "Geographic latitude coordinate of the property"
                            },
                            "livingArea": {
                              "type": "integer",
                              "description": "Living area size in square feet"
                            },
                            "location": {
                              "type": "array",
                              "items": {
                                "type": "integer"
                              }
                            },
                            "longitude": {
                              "type": "integer",
                              "description": "Geographic longitude coordinate of the property"
                            },
                            "lotSizeSquareFeet": {
                              "type": "integer",
                              "description": "Total lot size in square feet"
                            },
                            "neighborhood": {
                              "type": "string",
                              "description": "Name of the neighborhood or subdivision where the property is located"
                            },
                            "propertySubType": {
                              "type": "string",
                              "description": "More specific classification of the property type"
                            },
                            "propertyType": {
                              "type": "string",
                              "description": "General category of the property",
                              "enum": [
                                "RENTAL",
                                "MANUFACTURED_IN_PARK",
                                "COMMERCIAL_FOR_LEASE",
                                "FARM",
                                "RESIDENTIAL",
                                "RESIDENTIAL_INCOME",
                                "BUSINESS_OPPORTUNITY",
                                "COMMERCIAL",
                                "LAND",
                                "RESIDENTIAL_LEASE"
                              ]
                            },
                            "stories": {
                              "type": "string",
                              "description": "Number of stories/floors in the building"
                            },
                            "subdivisionName": {
                              "type": "string",
                              "description": "Name of the subdivision or planned community"
                            },
                            "yearBuilt": {
                              "type": "integer",
                              "description": "Year the property was originally constructed"
                            }
                          },
                          "description": "Core property characteristics and features"
                        },
                        "schools": {
                          "type": "object",
                          "properties": {
                            "elementarySchool": {
                              "type": "string",
                              "description": "Name of the elementary school serving this area"
                            },
                            "highSchool": {
                              "type": "string",
                              "description": "Name of the high school serving this area"
                            },
                            "middleOrJuniorSchool": {
                              "type": "string",
                              "description": "Name of the middle or junior high school serving this area"
                            }
                          },
                          "description": "Information about schools serving the property area"
                        },
                        "media": {
                          "type": "object",
                          "properties": {
                            "primaryListingImageUrl": {
                              "type": "string",
                              "description": "URL of the primary/featured listing image"
                            },
                            "photosCount": {
                              "type": "integer",
                              "description": "Total number of photos available for the listing"
                            },
                            "photosList": {
                              "type": "array",
                              "items": {
                                "properties": {},
                                "type": "object"
                              },
                              "description": "Array of photo objects with URLs and metadata"
                            }
                          },
                          "description": "Media and photo information for the listing"
                        },
                        "listingAgent": {
                          "type": "object",
                          "properties": {
                            "email": {
                              "type": "string",
                              "description": "Email address of the listing agent"
                            },
                            "firstName": {
                              "type": "string",
                              "description": "First name of the listing agent"
                            },
                            "fullName": {
                              "type": "string",
                              "description": "Full name of the listing agent"
                            },
                            "lastName": {
                              "type": "string",
                              "description": "Last name of the listing agent"
                            },
                            "mlsAgentId": {
                              "type": "string",
                              "description": "Unique MLS identifier for the listing agent"
                            },
                            "mlsCode": {
                              "type": "string",
                              "description": "MLS code associated with the listing agent"
                            },
                            "phone": {
                              "type": "string",
                              "description": "Phone number of the listing agent"
                            }
                          },
                          "description": "Information about the listing agent representing the property"
                        },
                        "listingOffice": {
                          "type": "object",
                          "properties": {
                            "address": {
                              "type": "string",
                              "description": "Street address of the listing office"
                            },
                            "city": {
                              "type": "string",
                              "description": "City where the listing office is located"
                            },
                            "email": {
                              "type": "string",
                              "description": "Email address of the listing office"
                            },
                            "mlsCode": {
                              "type": "string",
                              "description": "MLS code for the listing office"
                            },
                            "mlsOfficeId": {
                              "type": "string",
                              "description": "Unique MLS identifier for the listing office"
                            },
                            "name": {
                              "type": "string",
                              "description": "Name of the listing office/brokerage"
                            },
                            "phone": {
                              "type": "string",
                              "description": "Phone number of the listing office"
                            },
                            "postalCode": {
                              "type": "string",
                              "description": "ZIP/postal code of the listing office"
                            },
                            "stateOrProvince": {
                              "type": "string",
                              "description": "State or province where the listing office is located"
                            },
                            "websiteUrl": {
                              "type": "string",
                              "description": "Website URL of the listing office"
                            }
                          },
                          "description": "Information about the real estate office representing the listing"
                        },
                        "sellingAgent": {
                          "type": "object",
                          "properties": {
                            "email": {
                              "type": "string",
                              "description": "Email address of the selling agent"
                            },
                            "firstName": {
                              "type": "string",
                              "description": "First name of the selling agent"
                            },
                            "fullName": {
                              "type": "string",
                              "description": "Full name of the selling agent"
                            },
                            "lastName": {
                              "type": "string",
                              "description": "Last name of the selling agent"
                            },
                            "mlsAgentId": {
                              "type": "string",
                              "description": "Unique MLS identifier for the selling agent"
                            },
                            "mlsCode": {
                              "type": "string",
                              "description": "MLS code associated with the selling agent"
                            },
                            "phone": {
                              "type": "string",
                              "description": "Phone number of the selling agent"
                            }
                          },
                          "description": "Information about the selling/buyer's agent in the transaction"
                        },
                        "sellingOffice": {
                          "type": "object",
                          "properties": {
                            "address": {
                              "type": "string",
                              "description": "Street address of the selling office"
                            },
                            "city": {
                              "type": "string",
                              "description": "City where the selling office is located"
                            },
                            "email": {
                              "type": "string",
                              "description": "Email address of the selling office"
                            },
                            "mlsCode": {
                              "type": "string",
                              "description": "MLS code for the selling office"
                            },
                            "mlsOfficeId": {
                              "type": "string",
                              "description": "Unique MLS identifier for the selling office"
                            },
                            "name": {
                              "type": "string",
                              "description": "Name of the selling office/brokerage"
                            },
                            "phone": {
                              "type": "string",
                              "description": "Phone number of the selling office"
                            },
                            "postalCode": {
                              "type": "string",
                              "description": "ZIP/postal code of the selling office"
                            },
                            "stateOrProvince": {
                              "type": "string",
                              "description": "State or province where the selling office is located"
                            },
                            "websiteUrl": {
                              "type": "string",
                              "description": "Website URL of the selling office"
                            }
                          },
                          "description": "Information about the real estate office representing the buyer/selling side"
                        },
                        "public": {
                          "type": "object",
                          "properties": {
                            "absenteeType": {
                              "type": "string",
                              "description": "Classification of absentee ownership status"
                            },
                            "age": {
                              "type": "integer",
                              "description": "Age of the property (current year minus year built)"
                            },
                            "apn": {
                              "type": "string",
                              "description": "Assessor's Parcel Number (unique property identifier)"
                            },
                            "assessedImprovementValue": {
                              "type": "integer",
                              "description": "Assessed value of improvements/buildings on the property"
                            },
                            "assessedLandValue": {
                              "type": "integer",
                              "description": "Assessed value of the land only"
                            },
                            "assessedValue": {
                              "type": "integer",
                              "description": "Total assessed value (land + improvements) for tax purposes"
                            },
                            "auctionDate": {
                              "type": "string",
                              "description": "Date of foreclosure auction (if applicable)"
                            },
                            "bathrooms": {
                              "type": "integer",
                              "description": "Number of bathrooms from public records"
                            },
                            "bedrooms": {
                              "type": "integer",
                              "description": "Number of bedrooms from public records"
                            },
                            "companyName": {
                              "type": "string",
                              "description": "Name of the company/entity that owns the property (if corporate-owned)"
                            },
                            "deckArea": {
                              "type": "integer",
                              "description": "Square footage of deck area"
                            },
                            "documentType": {
                              "type": "string",
                              "description": "Type of deed or transfer document"
                            },
                            "documentTypeCode": {
                              "type": "string",
                              "description": "Abbreviated code for the document type"
                            },
                            "equity": {
                              "type": "integer",
                              "description": "Estimated equity amount"
                            },
                            "equityPercent": {
                              "type": "integer",
                              "description": "Equity as a percentage of property value"
                            },
                            "estimatedEquity": {
                              "type": "integer",
                              "description": "Calculated estimated equity"
                            },
                            "estimatedValue": {
                              "type": "integer",
                              "description": "Estimated current market value of the property"
                            },
                            "floodZoneDescription": {
                              "type": "string",
                              "description": "Detailed description of the FEMA flood zone"
                            },
                            "floodZoneType": {
                              "type": "string",
                              "description": "FEMA flood zone designation code"
                            },
                            "imageUrl": {
                              "type": "string",
                              "description": "URL to a property image or street view"
                            },
                            "landUse": {
                              "type": "string",
                              "description": "Zoning or land use classification"
                            },
                            "lastMortgage1Amount": {
                              "type": "integer",
                              "description": "Original amount of the first mortgage"
                            },
                            "lastSaleAmount": {
                              "type": "integer",
                              "description": "Sale price from the most recent transaction"
                            },
                            "lastSaleDate": {
                              "type": "string",
                              "description": "Date of the most recent sale"
                            },
                            "lastUpdateDate": {
                              "type": "string",
                              "description": "Date when the public record data was last updated"
                            },
                            "latitude": {
                              "type": "integer",
                              "description": "Geographic latitude coordinate from public records"
                            },
                            "lenderName": {
                              "type": "string",
                              "description": "Name of the mortgage lender"
                            },
                            "lienDocumentType": {
                              "type": "string",
                              "description": "Type of lien document recorded against the property"
                            },
                            "listingAmount": {
                              "type": "integer",
                              "description": "Current or most recent listing price"
                            },
                            "loanTypeCode": {
                              "type": "string",
                              "description": "Type of loan/mortgage"
                            },
                            "location": {
                              "type": "string",
                              "description": "Array containing geographic coordinates"
                            },
                            "longitude": {
                              "type": "integer",
                              "description": "Geographic longitude coordinate from public records"
                            },
                            "lotSquareFeet": {
                              "type": "integer",
                              "description": "Lot size in square feet"
                            },
                            "maturityDateFirst": {
                              "type": "string",
                              "description": "Maturity date of the first mortgage"
                            },
                            "medianIncome": {
                              "type": "integer",
                              "description": "Median household income for the area"
                            },
                            "neighborhood": {
                              "type": "string",
                              "description": "Name of the neighborhood from public records"
                            },
                            "noticeType": {
                              "type": "string",
                              "description": "Type of foreclosure notice (if applicable)"
                            },
                            "openMortgageBalance": {
                              "type": "integer",
                              "description": "Current outstanding mortgage balance"
                            },
                            "owner1FirstName": {
                              "type": "string",
                              "description": "Last name of the primary property owner"
                            },
                            "owner1LastName": {
                              "type": "string",
                              "description": "Last name of the primary property owner"
                            },
                            "owner2Company": {
                              "type": "string",
                              "description": "Company name if second owner is a corporate entity"
                            },
                            "owner2FirstName": {
                              "type": "string",
                              "description": "First name of the second property owner"
                            },
                            "owner2LastName": {
                              "type": "string",
                              "description": "Last name of the second property owner"
                            },
                            "parcelAccountNumber": {
                              "type": "string",
                              "description": "Tax parcel account number"
                            },
                            "patioArea": {
                              "type": "integer",
                              "description": "Square footage of patio area"
                            },
                            "poolArea": {
                              "type": "integer",
                              "description": "Square footage of pool area"
                            },
                            "portfolioPurchasedLast12Months": {
                              "type": "integer",
                              "description": "Number of properties purchased by this owner in the last 12 months"
                            },
                            "portfolioPurchasedLast6Months": {
                              "type": "integer",
                              "description": "Number of properties purchased by this owner in the last 6 months"
                            },
                            "pricePerSquareFoot": {
                              "type": "integer",
                              "description": "Price per square foot calculation"
                            },
                            "priorOwnerMonthsOwned": {
                              "type": "integer",
                              "description": "Number of months the prior owner held the property"
                            },
                            "priorSaleAmount": {
                              "type": "integer",
                              "description": "Sale price of the previous transaction"
                            },
                            "propertyId": {
                              "type": "string",
                              "description": "Unique identifier for the property in the system"
                            },
                            "propertyType": {
                              "type": "string",
                              "description": "General property category from public records"
                            },
                            "propertyUse": {
                              "type": "string",
                              "description": "Textual description of property use"
                            },
                            "propertyUseCode": {
                              "type": "string",
                              "description": "Numeric or coded classification of property use"
                            },
                            "recordingDate": {
                              "type": "string",
                              "description": "Date the deed was recorded with the county"
                            },
                            "rentAmount": {
                              "type": "integer",
                              "description": "Monthly rental amount (if applicable)"
                            },
                            "roomsCount": {
                              "type": "integer",
                              "description": "Total number of rooms in the property"
                            },
                            "squareFeet": {
                              "type": "integer",
                              "description": "Total square footage of the property"
                            },
                            "stories": {
                              "type": "integer",
                              "description": "Number of stories/floors from public records"
                            },
                            "suggestedRent": {
                              "type": "integer",
                              "description": "Estimated market rent for the property"
                            },
                            "taxDelinquentYear": {
                              "type": "integer",
                              "description": "Year of tax delinquency (if applicable)"
                            },
                            "taxType": {
                              "type": "string",
                              "description": "Type or classification of property tax"
                            },
                            "totalPortfolioEquity": {
                              "type": "integer",
                              "description": "Combined equity across all properties owned by this owner"
                            },
                            "totalPortfolioMortgageBalance": {
                              "type": "integer",
                              "description": "Combined mortgage balance across all properties owned by this owner"
                            },
                            "totalPortfolioValue": {
                              "type": "integer",
                              "description": "Combined estimated value of all properties owned by this owner"
                            },
                            "totalPropertiesOwned": {
                              "type": "integer",
                              "description": "Total number of properties owned by this owner"
                            },
                            "unitsCount": {
                              "type": "integer",
                              "description": "Number of rental units (for multi-family properties)"
                            },
                            "yearBuilt": {
                              "type": "integer",
                              "description": "Year the property was constructed from public records"
                            },
                            "yearsOwned": {
                              "type": "integer",
                              "description": "Number of years the current owner has held the property"
                            },
                            "basementFinishedPercent": {
                              "type": "integer",
                              "description": "Percentage of basement that is finished"
                            },
                            "basementSquareFeet": {
                              "type": "integer",
                              "description": "Total basement square footage"
                            },
                            "basementSquareFeetFinished": {
                              "type": "integer",
                              "description": "Finished basement square footage"
                            },
                            "basementSquareFeetUnFinished": {
                              "type": "integer",
                              "description": "Unfinished basement square footage"
                            },
                            "basementType": {
                              "type": "string",
                              "description": "Type or classification of basement"
                            },
                            "livingSquareFeet": {
                              "type": "integer",
                              "description": "Living area square footage (excluding garage, basement, etc.)"
                            },
                            "leadTypes": {
                              "type": "object",
                              "properties": {
                                "absenteeOwner": {
                                  "type": "boolean",
                                  "description": "Indicates if the property owner lives elsewhere (not owner-occupied)"
                                },
                                "adjustableRate": {
                                  "type": "boolean",
                                  "description": "Indicates if the property has an adjustable rate mortgage (ARM)"
                                },
                                "airConditioningAvailable": {
                                  "type": "boolean",
                                  "description": "Indicates if the property has air conditioning"
                                },
                                "assumable": {
                                  "type": "boolean",
                                  "description": "Indicates if the mortgage is assumable by a buyer"
                                },
                                "auction": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is scheduled for auction"
                                },
                                "basement": {
                                  "type": "boolean",
                                  "description": "Indicates if the property has a basement"
                                },
                                "cashBuyer": {
                                  "type": "boolean",
                                  "description": "Indicates if the property was purchased with cash (no financing)"
                                },
                                "corporateOwned": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is owned by a corporation or business entity"
                                },
                                "death": {
                                  "type": "boolean",
                                  "description": "Indicates if a death of an owner has been recorded"
                                },
                                "deck": {
                                  "type": "boolean"
                                },
                                "floodZone": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is located in a FEMA-designated flood zone"
                                },
                                "foreclosure": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is in foreclosure"
                                },
                                "forSale": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is currently listed for sale"
                                },
                                "freeClear": {
                                  "type": "boolean",
                                  "description": "Indicates if the property has no mortgage or liens (owned free and clear)"
                                },
                                "garage": {
                                  "type": "boolean",
                                  "description": "Indicates if the property has a garage"
                                },
                                "highEquity": {
                                  "type": "boolean",
                                  "description": "Indicates if the property has high equity (typically >50%)"
                                },
                                "inherited": {
                                  "type": "boolean",
                                  "description": "Indicates if the property was inherited by current owner"
                                },
                                "inStateAbsenteeOwner": {
                                  "type": "boolean",
                                  "description": "Indicates if the owner lives in the same state but not at the property"
                                },
                                "investorBuyer": {
                                  "type": "boolean",
                                  "description": "Indicates if the property was purchased by an investor"
                                },
                                "judgment": {
                                  "type": "string",
                                  "description": "Indicates if there is a judgment recorded against the property"
                                },
                                "MFH2to4": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is a multi-family home with 2-4 units"
                                },
                                "MFH5plus": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is a multi-family home with 5 or more units"
                                },
                                "negativeEquity": {
                                  "type": "boolean",
                                  "description": "Indicates if the property has negative equity (underwater mortgage)"
                                },
                                "outOfStateAbsenteeOwner": {
                                  "type": "boolean",
                                  "description": "Indicates if the owner lives in a different state than the property"
                                },
                                "ownerOccupied": {
                                  "type": "boolean",
                                  "description": "Indicates if the owner lives at the property"
                                },
                                "patio": {
                                  "type": "boolean",
                                  "description": "Indicates if the property has a patio"
                                },
                                "pool": {
                                  "type": "boolean",
                                  "description": "Indicates if the property has a swimming pool"
                                },
                                "preForeclosure": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is in pre-foreclosure status (notice filed)"
                                },
                                "priorOwnerIndividual": {
                                  "type": "boolean",
                                  "description": "Indicates if the previous owner was an individual (not corporate)"
                                },
                                "privateLender": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is financed by a private or hard money lender"
                                },
                                "reo": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is Real Estate Owned (bank-owned/foreclosed)"
                                },
                                "vacant": {
                                  "type": "boolean",
                                  "description": "Indicates if the property is currently vacant/unoccupied"
                                }
                              }
                            },
                            "address": {
                              "type": "object",
                              "properties": {
                                "address": {
                                  "type": "string",
                                  "description": "Full formatted address string"
                                },
                                "street": {
                                  "type": "string",
                                  "description": "Street address line"
                                },
                                "city": {
                                  "type": "string",
                                  "description": "City name"
                                },
                                "county": {
                                  "type": "string",
                                  "description": "County name"
                                },
                                "state": {
                                  "type": "string",
                                  "description": "State abbreviation"
                                },
                                "zip": {
                                  "type": "string",
                                  "description": "ZIP or postal code"
                                },
                                "label": {
                                  "type": "string",
                                  "description": "Address label or formatted description"
                                }
                              },
                              "description": "Property address from public records"
                            },
                            "mailAddress": {
                              "type": "object",
                              "properties": {
                                "address": {
                                  "type": "string",
                                  "description": "Full formatted mailing address string"
                                },
                                "street": {
                                  "type": "string",
                                  "description": "Street address line for mailing"
                                },
                                "city": {
                                  "type": "string",
                                  "description": "City name for mailing address"
                                },
                                "county": {
                                  "type": "string",
                                  "description": "County name for mailing address"
                                },
                                "state": {
                                  "type": "string",
                                  "description": "State abbreviation for mailing address"
                                },
                                "zip": {
                                  "type": "string",
                                  "description": "ZIP or postal code for mailing address"
                                },
                                "label": {
                                  "type": "string",
                                  "description": "Mailing address label or formatted description"
                                }
                              },
                              "description": "Mailing address for the property owner (where owner receives mail)"
                            }
                          },
                          "description": "Public record and property data from county/assessor records"
                        }
                      },
                      "description": "Core listing information and details"
                    }
                  },
                  "required": [
                    "listingId",
                    "listing"
                  ]
                }
              }
            }
          },
          "400": {
            "description": "400",
            "content": {
              "application/json": {
                "examples": {
                  "Result": {
                    "value": "{}"
                  }
                },
                "schema": {
                  "type": "object",
                  "properties": {}
                }
              }
            }
          }
        },
        "deprecated": true
      }
    }
  },
  "x-readme": {
    "headers": [],
    "explorer-enabled": true,
    "proxy-enabled": true
  },
  "x-readme-fauxas": true
}
```