MLS Detail API (legacy)

---
updatedAt: 2026-09-15T19:52:05.000Z
agentTools:
  projectIndex: https://developer.realestateapi.com/llms.txt
---

# MLS Detail API (legacy)

Get the Official MLS Listing Data for a specific Property - using a "listing_id" or an "address"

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
    "/v2/MLSDetail": {
      "post": {
        "summary": "MLS Detail API (legacy)",
        "description": "Get the Official MLS Listing Data for a specific Property - using a \"listing_id\" or an \"address\"",
        "operationId": "mls-detail-api",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "properties": {
                  "listing_id": {
                    "type": "integer",
                    "format": "int32",
                    "description": "provide the \"listingId\" from the MLS Search response object"
                  },
                  "id": {
                    "type": "integer",
                    "format": "int32",
                    "description": "provide a REAPI \"id\" from the MLS Search response object (NOTE: not all listings will have a public record \"id\")"
                  },
                  "address": {
                    "type": "string",
                    "description": "provide a fully formatted address to retrieve the most recent listing info for it"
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
                    "type": "string"
                  },
                  "city": {
                    "type": "string"
                  },
                  "state": {
                    "type": "string"
                  },
                  "zip": {
                    "type": "string"
                  },
                  "county": {
                    "type": "string"
                  },
                  "mls_number": {
                    "type": "string",
                    "description": "since not all MLS numbers are unique, please provide along with mls_board_code"
                  },
                  "mls_board_code": {
                    "type": "string",
                    "description": "helps resolve specific MLS numbers when there is a duplicate in different MLS board regions"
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
                    "data": {
                      "type": "object",
                      "properties": {
                        "listingId": {
                          "type": "integer"
                        },
                        "reapid": {
                          "type": "string",
                          "description": "REAP (Real Estate API) identifier"
                        },
                        "courtesyOf": {
                          "type": "string",
                          "description": "Courtesy information for the listing"
                        },
                        "customStatus": {
                          "type": "string",
                          "description": "Custom status field specific to the MLS board"
                        },
                        "daysOnMarket": {
                          "type": "integer",
                          "description": "Number of days the listing has been on the market"
                        },
                        "standardStatus": {
                          "type": "string",
                          "description": "Standardized listing status across all MLS boards"
                        },
                        "hasPhotos": {
                          "type": "boolean",
                          "description": "Indicates whether the listing has associated photos"
                        },
                        "isListed": {
                          "type": "string",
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
                        "listPrice": {
                          "type": "string",
                          "description": "Current listing price"
                        },
                        "mlsNumber": {
                          "type": "string",
                          "description": "MLS board-assigned listing number"
                        },
                        "mlsBoardCode": {
                          "type": "string",
                          "description": "Code identifying the specific MLS board"
                        },
                        "modificationTimestamp": {
                          "type": "string",
                          "description": "Timestamp of when the listing was last modified"
                        },
                        "priceChangeTimestamp": {
                          "type": "string",
                          "description": "Timestamp of the most recent price change"
                        },
                        "pricePerSqFt": {
                          "type": "integer",
                          "description": "Listing price per square foot"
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
                        "url": {
                          "type": "string",
                          "description": "URL to view the listing details"
                        },
                        "homedetails": {
                          "type": "object",
                          "properties": {
                            "appliances": {
                              "type": "array",
                              "items": {
                                "type": "string"
                              },
                              "description": "Frequency of HOA/association fee payments (e.g., Monthly, Annually, Quarterly)"
                            },
                            "associationFeeFrequency": {
                              "type": "string",
                              "description": "Frequency of HOA/association fee payments (e.g., Monthly, Annually, Quarterly)"
                            },
                            "cooling": {
                              "type": "string",
                              "description": "Type of cooling system(s) available in the property"
                            },
                            "directions": {
                              "type": "string",
                              "description": "Driving directions to the property"
                            },
                            "exteriorFeatures": {
                              "type": "integer",
                              "description": "Description of exterior features and amenities"
                            },
                            "fireplacesTotal": {
                              "type": "integer",
                              "description": "Total number of fireplaces in the property"
                            },
                            "fireplaceYn": {
                              "type": "boolean",
                              "description": "Indicates whether the property has a fireplace"
                            },
                            "flooring": {
                              "type": "string",
                              "description": "Types of flooring materials in the property"
                            },
                            "heating": {
                              "type": "string",
                              "description": "Type of heating system(s) in the property"
                            },
                            "lotFeatures": {
                              "type": "integer",
                              "description": "Features and characteristics of the lot/land"
                            },
                            "lotSizeAcres": {
                              "type": "integer",
                              "description": "Lot size in acres"
                            },
                            "lotSizeArea": {
                              "type": "integer",
                              "description": "Lot size in square feet"
                            },
                            "roof": {
                              "type": "string",
                              "description": "Type of roof material and construction"
                            },
                            "sewer": {
                              "type": "string",
                              "description": "Type of sewer system"
                            },
                            "taxAmount": {
                              "type": "integer",
                              "description": "Annual property tax amount"
                            },
                            "watersource": {
                              "type": "string",
                              "description": "Source of water for the property"
                            },
                            "zoning": {
                              "type": "string",
                              "description": "Property zoning classification"
                            }
                          },
                          "description": "Detailed information about the property's features and characteristics"
                        },
                        "address": {
                          "type": "object",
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
                              "description": "Full address as a single string (not parsed into components)"
                            },
                            "zipCode": {
                              "type": "string",
                              "description": "ZIP or postal code"
                            }
                          },
                          "description": "Property address information"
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
                              "description": "Textual description of bathroom count (may include fractional bathrooms)"
                            },
                            "bathroomsHalf": {
                              "type": "integer",
                              "description": "Number of half bathrooms (toilet + sink, no shower/tub)"
                            },
                            "bathroomsTotal": {
                              "type": "integer",
                              "description": "Total number of bathrooms (full + half combined)"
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
                              "description": "Geographic longitude coordinate from public records"
                            },
                            "lotSizeSquareFeet": {
                              "type": "integer",
                              "description": "Lot size in square feet from public records"
                            },
                            "neighborhood": {
                              "type": "string",
                              "description": "Name of the neighborhood from public records"
                            },
                            "propertySubType": {
                              "type": "string",
                              "description": "Specific property classification from public records"
                            },
                            "propertyType": {
                              "type": "string",
                              "description": "General property category from public records"
                            },
                            "stories": {
                              "type": "string",
                              "description": "Number of stories/floors from public records"
                            },
                            "subdivisionName": {
                              "type": "string",
                              "description": "Name of the subdivision from public records"
                            },
                            "yearBuilt": {
                              "type": "integer",
                              "description": "Year the property was constructed from public records"
                            }
                          },
                          "description": "Core property characteristics and features"
                        },
                        "schools": {
                          "type": "object",
                          "description": "Information about schools serving the property area",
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
                            },
                            "schoolDistrict": {
                              "type": "string",
                              "description": "Name of the school district"
                            }
                          }
                        },
                        "media": {
                          "type": "object",
                          "description": "Media and photo information for the listing",
                          "properties": {
                            "primaryListingImageUrl": {
                              "type": "string",
                              "description": "URL of the primary/featured listing image"
                            },
                            "photosCount": {
                              "type": "string",
                              "description": "Total number of photos available for the listing"
                            },
                            "photosList": {
                              "type": "array",
                              "items": {
                                "properties": {
                                  "lowRes": {
                                    "type": "string",
                                    "description": "URL for low-resolution version of the photo (300px width)"
                                  },
                                  "midRes": {
                                    "type": "string",
                                    "description": "URL for medium-resolution version of the photo (900px width)"
                                  },
                                  "highRes": {
                                    "type": "string",
                                    "description": "URL for high-resolution/full-size version of the photo"
                                  }
                                },
                                "type": "object"
                              },
                              "description": "Array of photo objects with URLs at different resolutions"
                            }
                          }
                        },
                        "listingAgent": {
                          "type": "object",
                          "description": "Information about the listing agent representing the property",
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
                          }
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
                          "description": "Information about the real estate office representing the buyer/selling side",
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
                          }
                        },
                        "openHouses": {
                          "type": "object",
                          "properties": {
                            "openHouseDate": {
                              "type": "string",
                              "description": "Date of the open house event"
                            },
                            "openHouseStatus": {
                              "type": "string",
                              "description": "Status of the open house event"
                            },
                            "openHouseType": {
                              "type": "string",
                              "description": "Type or format of the open house"
                            },
                            "officeMLSId": {
                              "type": "string",
                              "description": "MLS identifier for the office hosting the open house"
                            },
                            "memberMLSId": {
                              "type": "string",
                              "description": "MLS identifier for the agent/member hosting the open house"
                            },
                            "openHouseRemarks": {
                              "type": "string",
                              "description": "Additional notes or instructions about the open house"
                            },
                            "updatedAt": {
                              "type": "string",
                              "description": "Timestamp of when the open house information was last updated"
                            },
                            "directions": {
                              "type": "string",
                              "description": "Directions or instructions for finding/attending the open house"
                            },
                            "openHouseEndTime": {
                              "type": "string",
                              "description": "End time of the open house event"
                            },
                            "openHouseStartTime": {
                              "type": "string",
                              "description": "Start time of the open house event"
                            },
                            "refreshments": {
                              "type": "string",
                              "description": "Information about refreshments available at the open house"
                            },
                            "openHouseModificationTimestamp": {
                              "type": "string",
                              "description": "Timestamp of when the open house record was last modified"
                            }
                          },
                          "description": "Array of scheduled open house events for the property"
                        }
                      },
                      "description": "Contains the MLS listing detail information",
                      "required": [
                        "listingId"
                      ]
                    }
                  },
                  "required": [
                    "data"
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