type Property = {
    _id: string
    title: string
    location: string
    type: string
    price: number
    units: number
    status: string
    rating: number
    images: string[]
}

type PropertyCardProps = {
    property: Property
}

function PropertyCard({ property }: PropertyCardProps) {
    return (
        <div className="bg-white text-black p-4 border border-gray-300 rounded-lg shadow-md w-80">
            {/* Image placeholder */}
            <div className="bg-gray-200 text-gray-500 mb-2">
                <img src={property.images[0]} className="h-48 w-full object-cover" />
            </div>
            
            {/* Title and location */}
            <div>
                <h2>{property.title}</h2>
                <p>{property.location}</p>
            </div>
            
            {/* Price and rating */}
            <div>
                <p>Price: Rs.{property.price}/night</p>
                <p>Rating: {property.rating}⭐</p>
            </div>
        </div>
    )
}

export default PropertyCard